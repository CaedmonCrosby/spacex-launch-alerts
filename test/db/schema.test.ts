import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from './database';

const TABLES = ['subscribers', 'alert_emails', 'notified_launches'] as const;
const FUNCTION_CALLS = [
  `select public.upsert_subscriber('a@example.com', 'daily', array['all'], repeat('a', 43))`,
  `select public.unsubscribe(repeat('a', 43))`,
  `select * from public.alert_subscribers(array[]::uuid[], null, 10)`,
  `select public.claim_alert_email(gen_random_uuid(), null, 'digest', current_date, array[gen_random_uuid()], '{}')`,
  `select * from public.take_pending_alert_emails(23)`,
  `select public.finish_alert_email(gen_random_uuid(), 'sent', 're_1')`,
];

let db: TestDatabase;
let owner: pg.Client;

beforeAll(async () => {
  db = await createTestDatabase();
  owner = await db.connect();
});

afterAll(async () => {
  await db.drop();
});

let tokenCounter = 0;
function newToken(): string {
  tokenCounter++;
  return `${'t'.repeat(40)}${String(tokenCounter).padStart(3, '0')}`;
}

async function addSubscriber(
  values: { email?: string; frequency?: string; launchTypes?: string[]; token?: string } = {},
): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(
    `insert into public.subscribers (email, frequency, launch_types, unsubscribe_token)
     values ($1, $2, $3, $4) returning id`,
    [
      values.email ?? `${randomUUID()}@example.com`,
      values.frequency ?? 'daily',
      values.launchTypes ?? ['all'],
      values.token ?? newToken(),
    ],
  );
  const id = rows[0]?.id;
  if (id === undefined) throw new Error('insert returned no id');
  return id;
}

async function claim(
  client: pg.Client,
  input: {
    subscriberId: string;
    expectedLastDigestDay?: string | null;
    kind?: 'digest' | 'early';
    day?: string;
    launchIds: string[];
  },
): Promise<string | null> {
  const { rows } = await client.query<{ id: string | null }>(
    `select public.claim_alert_email($1, $2, $3, $4, $5, $6) as id`,
    [
      input.subscriberId,
      input.expectedLastDigestDay ?? null,
      input.kind ?? 'digest',
      input.day ?? '2027-01-01',
      input.launchIds,
      '{"to":["x@example.com"]}',
    ],
  );
  return rows[0]?.id ?? null;
}

async function historyOf(subscriberId: string, launchIds: string[] = []): Promise<{
  last_digest_day: string | null;
  notified_launch_ids: string[];
}> {
  const { rows } = await owner.query<{ id: string; last_digest_day: string | null; notified_launch_ids: string[] }>(
    `select * from public.alert_subscribers($1, null, 1000)`,
    [launchIds],
  );
  const row = rows.find((candidate) => candidate.id === subscriberId);
  if (row === undefined) throw new Error('subscriber not listed');
  return row;
}

function expectCode(promise: Promise<unknown>, code: string): Promise<void> {
  return expect(promise).rejects.toMatchObject({ code });
}

describe('access with the public API keys', () => {
  it.each(['anon', 'authenticated'] as const)(
    '%s cannot read, write or call any function',
    async (role) => {
      const id = await addSubscriber();
      const client = await db.connectAs(role);
      for (const table of TABLES) {
        await expectCode(client.query(`select * from public.${table}`), '42501');
        await expectCode(client.query(`delete from public.${table}`), '42501');
      }
      await expectCode(
        client.query(
          `insert into public.subscribers (email, frequency, launch_types, unsubscribe_token)
           values ('evil@example.com', 'daily', array['all'], repeat('e', 43))`,
        ),
        '42501',
      );
      await expectCode(
        client.query(`update public.subscribers set frequency = 'weekly' where id = $1`, [id]),
        '42501',
      );
      for (const call of FUNCTION_CALLS) await expectCode(client.query(call), '42501');
    },
  );

  it('grants execute on every function in public to service_role only', async () => {
    const { rows } = await owner.query<{ fn: string; anon: boolean; authenticated: boolean; service: boolean }>(
      `select p.oid::regprocedure::text as fn,
              has_function_privilege('anon', p.oid, 'execute') as anon,
              has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
              has_function_privilege('service_role', p.oid, 'execute') as service
       from pg_proc p where p.pronamespace = 'public'::regnamespace order by 1`,
    );
    expect(rows).toHaveLength(FUNCTION_CALLS.length);
    for (const row of rows) expect(row).toEqual({ fn: row.fn, anon: false, authenticated: false, service: true });
  });

  it('has row level security on every table in public', async () => {
    const { rows } = await owner.query<{ relname: string; relrowsecurity: boolean }>(
      `select relname, relrowsecurity from pg_class
       where relnamespace = 'public'::regnamespace and relkind = 'r' order by relname`,
    );
    expect(rows).toEqual(
      [...TABLES].sort().map((relname) => ({ relname, relrowsecurity: true })),
    );
  });

  it('still hides every row from anon if the table grants come back', async () => {
    const id = await addSubscriber();
    await owner.query(`grant all on all tables in schema public to anon`);
    try {
      const anon = await db.connectAs('anon');
      const { rows } = await anon.query(`select * from public.subscribers`);
      expect(rows).toEqual([]);
      const updated = await anon.query(`update public.subscribers set frequency = 'weekly' where id = $1`, [id]);
      expect(updated.rowCount).toBe(0);
      const deleted = await anon.query(`delete from public.subscribers where id = $1`, [id]);
      expect(deleted.rowCount).toBe(0);
      await expectCode(
        anon.query(
          `insert into public.subscribers (email, frequency, launch_types, unsubscribe_token)
           values ('evil@example.com', 'daily', array['all'], repeat('e', 43))`,
        ),
        '42501',
      );
    } finally {
      await owner.query(`revoke all on all tables in schema public from anon`);
    }
  });

  it('lets service_role call the functions', async () => {
    const service = await db.connectAs('service_role');
    await service.query(
      `select public.upsert_subscriber('service@example.com', 'weekly', array['starship'], $1)`,
      [newToken()],
    );
    const { rows } = await service.query(`select * from public.alert_subscribers(array[]::uuid[], null, 1000)`);
    expect(rows.length).toBeGreaterThan(0);
  });
});

describe('subscriber constraints', () => {
  it.each([
    ['an unknown frequency', { frequency: 'hourly' }, 'frequency_choice'],
    ['an unknown launch type', { launchTypes: ['falcon'] }, 'launch_types_choice'],
    ['no launch types', { launchTypes: [] }, 'launch_types_choice'],
    ['all with another type', { launchTypes: ['all', 'starlink'] }, 'launch_types_choice'],
    ['important_only with only starlink', { frequency: 'important_only', launchTypes: ['starlink'] }, 'important_only_can_match'],
    ['important_only with starlink and major', { frequency: 'important_only', launchTypes: ['starlink', 'major'] }, 'important_only_can_match'],
    ['an uppercase email', { email: 'Someone@Example.com' }, 'email_format'],
    ['an email without a domain', { email: 'someone@example' }, 'email_format'],
    ['a short unsubscribe token', { token: 'abc' }, 'unsubscribe_token_format'],
  ])('rejects %s', async (_label, values, constraint) => {
    await expect(addSubscriber(values)).rejects.toMatchObject({ code: '23514', constraint });
  });

  it('rejects a null launch type', async () => {
    await expect(
      owner.query(
        `insert into public.subscribers (email, frequency, launch_types, unsubscribe_token)
         values ('null-type@example.com', 'daily', array['starship', null], $1)`,
        [newToken()],
      ),
    ).rejects.toMatchObject({ code: '23514', constraint: 'launch_types_choice' });
  });

  it('accepts important_only with an important type', async () => {
    await expect(
      addSubscriber({ frequency: 'important_only', launchTypes: ['starship', 'starlink'] }),
    ).resolves.toBeTypeOf('string');
    await expect(addSubscriber({ frequency: 'important_only', launchTypes: ['all'] })).resolves.toBeTypeOf(
      'string',
    );
  });
});

describe('upsert_subscriber', () => {
  it('replaces preferences and keeps the original unsubscribe token', async () => {
    const first = newToken();
    await owner.query(`select public.upsert_subscriber('keep@example.com', 'daily', array['all'], $1)`, [first]);
    await owner.query(
      `select public.upsert_subscriber('keep@example.com', 'weekly', array['starship', 'crewed'], $1)`,
      [newToken()],
    );
    const { rows } = await owner.query(
      `select frequency, launch_types, unsubscribe_token from public.subscribers where email = 'keep@example.com'`,
    );
    expect(rows).toEqual([{ frequency: 'weekly', launch_types: ['starship', 'crewed'], unsubscribe_token: first }]);
  });
});

describe('unsubscribe', () => {
  it('deletes the subscriber and their email history, then reports no match', async () => {
    const token = newToken();
    const id = await addSubscriber({ token });
    const emailId = await claim(owner, { subscriberId: id, launchIds: [randomUUID()] });
    expect(emailId).not.toBeNull();

    const first = await owner.query<{ matched: boolean }>(`select public.unsubscribe($1) as matched`, [token]);
    expect(first.rows[0]?.matched).toBe(true);
    const second = await owner.query<{ matched: boolean }>(`select public.unsubscribe($1) as matched`, [token]);
    expect(second.rows[0]?.matched).toBe(false);

    const left = await owner.query(
      `select (select count(*) from public.alert_emails where subscriber_id = $1)::int as emails,
              (select count(*) from public.notified_launches where subscriber_id = $1)::int as launches`,
      [id],
    );
    expect(left.rows[0]).toEqual({ emails: 0, launches: 0 });
  });
});

describe('claim_alert_email', () => {
  it('records the email as pending and its launches as notified', async () => {
    const id = await addSubscriber();
    const launches = [randomUUID(), randomUUID()];
    const emailId = await claim(owner, { subscriberId: id, launchIds: launches, day: '2027-01-05' });

    const { rows } = await owner.query(`select status, kind, utc_day from public.alert_emails where id = $1`, [emailId]);
    expect(rows).toEqual([{ status: 'pending', kind: 'digest', utc_day: '2027-01-05' }]);
    const history = await historyOf(id, launches);
    expect(history.last_digest_day).toBe('2027-01-05');
    expect(history.notified_launch_ids).toEqual([...launches].sort());
  });

  it('refuses a launch the subscriber was already told about', async () => {
    const id = await addSubscriber();
    const launch = randomUUID();
    await claim(owner, { subscriberId: id, launchIds: [launch], kind: 'early' });
    expect(await claim(owner, { subscriberId: id, launchIds: [randomUUID(), launch], kind: 'early' })).toBeNull();
  });

  it('refuses when a digest was recorded after the caller read the history', async () => {
    const id = await addSubscriber();
    await claim(owner, { subscriberId: id, launchIds: [randomUUID()], day: '2027-01-01' });
    expect(
      await claim(owner, { subscriberId: id, expectedLastDigestDay: null, launchIds: [randomUUID()], day: '2027-01-02' }),
    ).toBeNull();
    expect(
      await claim(owner, {
        subscriberId: id,
        expectedLastDigestDay: '2027-01-01',
        launchIds: [randomUUID()],
        day: '2027-01-02',
      }),
    ).not.toBeNull();
  });

  it('returns null for a subscriber who is gone', async () => {
    expect(await claim(owner, { subscriberId: randomUUID(), launchIds: [randomUUID()] })).toBeNull();
  });

  it('refuses an empty launch list', async () => {
    const id = await addSubscriber();
    await expect(claim(owner, { subscriberId: id, launchIds: [] })).rejects.toThrow('at least one launch');
  });

  it('lets only one of two concurrent claims for a subscriber through', async () => {
    const id = await addSubscriber();
    const first = await db.connectAs('service_role');
    const second = await db.connectAs('service_role');

    await first.query('begin');
    const firstId = await claim(first, { subscriberId: id, launchIds: [randomUUID()] });
    let secondSettled = false;
    const secondClaim = claim(second, { subscriberId: id, launchIds: [randomUUID()] }).finally(() => {
      secondSettled = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(secondSettled).toBe(false);
    await first.query('commit');

    expect(firstId).not.toBeNull();
    expect(await secondClaim).toBeNull();
  });
});

describe('take_pending_alert_emails and finish_alert_email', () => {
  it('expires pending emails older than the retry window and returns the rest', async () => {
    const id = await addSubscriber();
    const old = await claim(owner, { subscriberId: id, launchIds: [randomUUID()], kind: 'early' });
    const recent = await claim(owner, { subscriberId: id, launchIds: [randomUUID()], kind: 'early' });
    await owner.query(`update public.alert_emails set created_at = now() - interval '24 hours' where id = $1`, [old]);

    const { rows } = await owner.query<{ id: string }>(`select id from public.take_pending_alert_emails(23)`);
    const ids = rows.map((row) => row.id);
    expect(ids).toContain(recent);
    expect(ids).not.toContain(old);
    const expired = await owner.query(`select status from public.alert_emails where id = $1`, [old]);
    expect(expired.rows).toEqual([{ status: 'expired' }]);
  });

  it('keeps the launches of an expired email recorded', async () => {
    const id = await addSubscriber();
    const launch = randomUUID();
    const emailId = await claim(owner, { subscriberId: id, launchIds: [launch] });
    await owner.query(`update public.alert_emails set created_at = now() - interval '24 hours' where id = $1`, [emailId]);
    await owner.query(`select * from public.take_pending_alert_emails(23)`);
    expect((await historyOf(id, [launch])).notified_launch_ids).toEqual([launch]);
  });

  it('records a sent email with its Resend id', async () => {
    const id = await addSubscriber();
    const emailId = await claim(owner, { subscriberId: id, launchIds: [randomUUID()] });
    await owner.query(`select public.finish_alert_email($1, 'sent', 're_123')`, [emailId]);
    const { rows } = await owner.query(`select status, resend_id from public.alert_emails where id = $1`, [emailId]);
    expect(rows).toEqual([{ status: 'sent', resend_id: 're_123' }]);
  });

  it('releases the launches and the digest day of a rejected email', async () => {
    const id = await addSubscriber();
    const launch = randomUUID();
    const emailId = await claim(owner, { subscriberId: id, launchIds: [launch] });
    await owner.query(`select public.finish_alert_email($1, 'rejected', null)`, [emailId]);
    const history = await historyOf(id, [launch]);
    expect(history).toMatchObject({ last_digest_day: null, notified_launch_ids: [] });
    expect(await claim(owner, { subscriberId: id, launchIds: [launch] })).not.toBeNull();
  });

  it('leaves an email that is no longer pending alone', async () => {
    const id = await addSubscriber();
    const launch = randomUUID();
    const emailId = await claim(owner, { subscriberId: id, launchIds: [launch] });
    await owner.query(`select public.finish_alert_email($1, 'sent', 're_1')`, [emailId]);
    await owner.query(`select public.finish_alert_email($1, 'rejected', null)`, [emailId]);
    const { rows } = await owner.query(`select status from public.alert_emails where id = $1`, [emailId]);
    expect(rows).toEqual([{ status: 'sent' }]);
    expect((await historyOf(id, [launch])).notified_launch_ids).toEqual([launch]);
  });
});

describe('alert_subscribers', () => {
  it('pages by id and limits notified launches to the ones asked about', async () => {
    const asked = randomUUID();
    const other = randomUUID();
    const id = await addSubscriber();
    await claim(owner, { subscriberId: id, launchIds: [asked, other], kind: 'early' });
    expect((await historyOf(id, [asked])).notified_launch_ids).toEqual([asked]);

    const all = await owner.query<{ id: string }>(`select id from public.alert_subscribers(array[]::uuid[], null, 1000)`);
    const ids = all.rows.map((row) => row.id);
    expect(ids).toEqual([...ids].sort());
    const firstPage = await owner.query<{ id: string }>(`select id from public.alert_subscribers(array[]::uuid[], null, 2)`);
    const lastOfFirst = firstPage.rows.at(-1)?.id;
    const secondPage = await owner.query<{ id: string }>(
      `select id from public.alert_subscribers(array[]::uuid[], $1, 2)`,
      [lastOfFirst],
    );
    expect(secondPage.rows.map((row) => row.id)).toEqual(ids.slice(2, 4));
  });

  it('counts only digests toward the last digest day', async () => {
    const id = await addSubscriber();
    await claim(owner, { subscriberId: id, launchIds: [randomUUID()], kind: 'early', day: '2027-02-01' });
    expect((await historyOf(id)).last_digest_day).toBeNull();
  });
});
