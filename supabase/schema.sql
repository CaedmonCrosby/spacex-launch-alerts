-- SpaceX Launch Alerts database schema.
--
-- Run once on a new Supabase project, in the SQL Editor or with psql. It fails
-- on a database that already has the old subscribers table; drop that first.
--
-- Only the Pages Functions and the daily Worker touch these tables, with the
-- service_role key. Row level security is on with no policies, and anon and
-- authenticated have no grants, so the public API keys can't read or change
-- anything.

begin;

create table public.subscribers (
  id uuid primary key default gen_random_uuid(),
  email text not null unique
    constraint email_format check (
      length(email) <= 254
      and email = lower(btrim(email))
      and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    ),
  frequency text not null
    constraint frequency_choice check (frequency in ('daily', 'every_3_days', 'weekly', 'important_only')),
  launch_types text[] not null
    constraint launch_types_choice check (
      cardinality(launch_types) between 1 and 5
      and array_position(launch_types, null) is null
      and launch_types <@ array['starship', 'starlink', 'crewed', 'artemis', 'major', 'all']
      and (array_position(launch_types, 'all') is null or cardinality(launch_types) = 1)
    ),
  unsubscribe_token text not null unique
    constraint unsubscribe_token_format check (unsubscribe_token ~ '^[A-Za-z0-9_-]{43}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- important_only sends only Starship, crewed and Artemis launches, so it
  -- needs one of those types, or all, to ever send anything.
  constraint important_only_can_match check (
    frequency <> 'important_only'
    or launch_types && array['starship', 'crewed', 'artemis', 'all']
  )
);

-- One row per email the Worker decided to send. The id is the Resend
-- Idempotency-Key, and request_body is the exact JSON sent, so a retry is
-- byte-identical.
create table public.alert_emails (
  id uuid primary key default gen_random_uuid(),
  subscriber_id uuid not null references public.subscribers (id) on delete cascade,
  kind text not null constraint kind_choice check (kind in ('digest', 'early')),
  utc_day date not null,
  request_body text not null,
  status text not null default 'pending'
    constraint status_choice check (status in ('pending', 'sent', 'rejected', 'expired')),
  resend_id text,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  constraint finished_unless_pending check ((status = 'pending') = (finished_at is null)),
  constraint resend_id_only_when_sent check (status = 'sent' or resend_id is null)
);

create unique index alert_emails_one_digest_per_day
  on public.alert_emails (subscriber_id, utc_day)
  where kind = 'digest' and status <> 'rejected';

create index alert_emails_pending on public.alert_emails (created_at) where status = 'pending';

-- Which launches each subscriber has been told about. The primary key stops a
-- launch going to the same subscriber twice.
create table public.notified_launches (
  subscriber_id uuid not null references public.subscribers (id) on delete cascade,
  launch_id uuid not null,
  email_id uuid not null references public.alert_emails (id) on delete cascade,
  primary key (subscriber_id, launch_id)
);

create index notified_launches_email on public.notified_launches (email_id);

alter table public.subscribers enable row level security;
alter table public.alert_emails enable row level security;
alter table public.notified_launches enable row level security;

revoke all on table public.subscribers, public.alert_emails, public.notified_launches
  from public, anon, authenticated;
grant select, insert, update, delete
  on table public.subscribers, public.alert_emails, public.notified_launches
  to service_role;

-- Adds a subscriber, or replaces an existing subscriber's preferences. An
-- existing subscriber keeps their token, so older unsubscribe links still work.
create function public.upsert_subscriber(
  p_email text,
  p_frequency text,
  p_launch_types text[],
  p_unsubscribe_token text
) returns void
language sql
set search_path = ''
as $$
  insert into public.subscribers (email, frequency, launch_types, unsubscribe_token)
  values (p_email, p_frequency, p_launch_types, p_unsubscribe_token)
  on conflict (email) do update
    set frequency = excluded.frequency,
        launch_types = excluded.launch_types,
        updated_at = now();
$$;

-- Deletes the subscriber with this token, with their email history. Returns
-- whether one matched.
create function public.unsubscribe(p_token text) returns boolean
language sql
set search_path = ''
as $$
  with deleted as (
    delete from public.subscribers where unsubscribe_token = p_token returning 1
  )
  select exists (select 1 from deleted);
$$;

-- Subscribers in id order, after p_after, with their latest digest day and the
-- launches from p_launch_ids they were already told about.
create function public.alert_subscribers(p_launch_ids uuid[], p_after uuid, p_limit integer)
returns table (
  id uuid,
  email text,
  frequency text,
  launch_types text[],
  unsubscribe_token text,
  last_digest_day date,
  notified_launch_ids uuid[]
)
language sql
stable
set search_path = ''
as $$
  select
    s.id,
    s.email,
    s.frequency,
    s.launch_types,
    s.unsubscribe_token,
    (
      select max(e.utc_day) from public.alert_emails e
      where e.subscriber_id = s.id and e.kind = 'digest' and e.status <> 'rejected'
    ),
    coalesce(
      (
        select array_agg(n.launch_id order by n.launch_id) from public.notified_launches n
        where n.subscriber_id = s.id and n.launch_id = any (p_launch_ids)
      ),
      '{}'
    )
  from public.subscribers s
  where p_after is null or s.id > p_after
  order by s.id
  limit p_limit;
$$;

-- Records an email as pending and its launches as notified, atomically.
-- Returns null, and records nothing, when the subscriber is gone, a digest was
-- recorded since the caller read p_expected_last_digest_day, or any launch was
-- already recorded for this subscriber. The subscriber row lock makes
-- concurrent claims for one subscriber run one after the other.
create function public.claim_alert_email(
  p_subscriber_id uuid,
  p_expected_last_digest_day date,
  p_kind text,
  p_utc_day date,
  p_launch_ids uuid[],
  p_request_body text
) returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_email_id uuid;
begin
  if coalesce(cardinality(p_launch_ids), 0) = 0 then
    raise exception 'claim_alert_email needs at least one launch';
  end if;

  perform 1 from public.subscribers where id = p_subscriber_id for update;
  if not found then
    return null;
  end if;

  if (
    select max(utc_day) from public.alert_emails
    where subscriber_id = p_subscriber_id and kind = 'digest' and status <> 'rejected'
  ) is distinct from p_expected_last_digest_day then
    return null;
  end if;

  if exists (
    select 1 from public.notified_launches
    where subscriber_id = p_subscriber_id and launch_id = any (p_launch_ids)
  ) then
    return null;
  end if;

  insert into public.alert_emails (subscriber_id, kind, utc_day, request_body)
  values (p_subscriber_id, p_kind, p_utc_day, p_request_body)
  returning id into v_email_id;

  insert into public.notified_launches (subscriber_id, launch_id, email_id)
  select p_subscriber_id, launch_id, v_email_id
  from unnest(p_launch_ids) as launch_id;

  return v_email_id;
end;
$$;

-- Expires pending emails older than p_max_age_hours, then returns the rest,
-- oldest first. Resend forgets idempotency keys after 24 hours, so an expired
-- email is never sent again, and its launches stay recorded.
create function public.take_pending_alert_emails(p_max_age_hours integer)
returns table (id uuid, request_body text)
language plpgsql
set search_path = ''
as $$
begin
  update public.alert_emails
  set status = 'expired', finished_at = now()
  where status = 'pending' and created_at < now() - make_interval(hours => p_max_age_hours);

  return query
    select e.id, e.request_body from public.alert_emails e
    where e.status = 'pending'
    order by e.created_at;
end;
$$;

-- Records the result of sending a pending email. A rejected email releases its
-- launches. Emails that are no longer pending are left as they are.
create function public.finish_alert_email(p_email_id uuid, p_status text, p_resend_id text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_status not in ('sent', 'rejected') then
    raise exception 'finish_alert_email status must be sent or rejected';
  end if;

  update public.alert_emails
  set status = p_status,
      resend_id = case when p_status = 'sent' then p_resend_id end,
      finished_at = now()
  where id = p_email_id and status = 'pending';

  if found and p_status = 'rejected' then
    delete from public.notified_launches where email_id = p_email_id;
  end if;
end;
$$;

revoke all on function
  public.upsert_subscriber(text, text, text[], text),
  public.unsubscribe(text),
  public.alert_subscribers(uuid[], uuid, integer),
  public.claim_alert_email(uuid, date, text, date, uuid[], text),
  public.take_pending_alert_emails(integer),
  public.finish_alert_email(uuid, text, text)
  from public, anon, authenticated;

grant execute on function
  public.upsert_subscriber(text, text, text[], text),
  public.unsubscribe(text),
  public.alert_subscribers(uuid[], uuid, integer),
  public.claim_alert_email(uuid, date, text, date, uuid[], text),
  public.take_pending_alert_emails(integer),
  public.finish_alert_email(uuid, text, text)
  to service_role;

commit;
