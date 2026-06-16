-- Supabase schema for SpaceX Launch Alerts
-- Run this in the Supabase SQL Editor (or via migration)

create table if not exists public.subscribers (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  frequency text not null default 'daily',
  launch_types jsonb not null default '["all"]'::jsonb,
  last_notified_at timestamptz,
  unsubscribe_token text not null unique,
  created_at timestamptz not null default now()
);

-- Optional: add comment for documentation
comment on table public.subscribers is 'Email subscribers for SpaceX Launch Alerts. Stores preferences and tokens for one-click unsubscribe.';

-- Recommended indexes (performance)
create index if not exists idx_subscribers_email on public.subscribers (email);
create index if not exists idx_subscribers_unsubscribe_token on public.subscribers (unsubscribe_token);
create index if not exists idx_subscribers_last_notified on public.subscribers (last_notified_at);

-- Row Level Security (RLS) — IMPORTANT for production
-- Since we use the SERVICE_ROLE key from the worker/functions (server-side only),
-- we can keep RLS enabled but add a policy that denies all anonymous access.
alter table public.subscribers enable row level security;

-- Deny all public access. The service role key bypasses RLS.
create policy "Deny all to anon" on public.subscribers
  for all
  to anon
  using (false);

-- (Optional but recommended) You can also add a policy for authenticated users if you ever expose a user-facing settings page in the future.
-- For now this project only uses the service role key.

-- Example of how to manually test insert (do NOT use in production without service key):
-- insert into subscribers (email, frequency, launch_types, unsubscribe_token)
-- values ('test@example.com', 'daily', '["starlink","starship"]', 'demo-token-123');
