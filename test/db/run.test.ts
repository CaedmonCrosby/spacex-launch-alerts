import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUnsubscribeToken } from '../../functions/_lib/subscribe';
import type { Launch } from '../../daily-worker/src/launch-library';
import { postToResend } from '../../daily-worker/src/resend';
import { runAlerts, type RunDeps, type RunReport } from '../../daily-worker/src/run';
import { supabaseAlertStore, type AlertStore } from '../../daily-worker/src/store';
import { fakeResend } from '../fake-resend';
import { testLaunch } from '../launches';
import { createTestDatabase, rpcFetch, type TestDatabase } from './database';

const CONFIG = {
  siteUrl: 'https://alerts.example',
  fromEmail: 'Alerts <alerts@example.com>',
  postalAddress: '1 Example St, Springfield, ST 00000',
};
const MARCH_1 = new Date('2027-03-01T00:30:00Z');

let db: TestDatabase;
let owner: pg.Client;

beforeAll(async () => {
  db = await createTestDatabase();
  owner = await db.connect();
});

afterAll(async () => {
  await db.drop();
});

beforeEach(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await owner.query('truncate public.subscribers cascade');
});

async function subscribe(email: string, frequency = 'daily', launchTypes = ['all']): Promise<string> {
  const token = randomUnsubscribeToken();
  await owner.query(`select public.upsert_subscriber($1, $2, $3, $4)`, [email, frequency, launchTypes, token]);
  return token;
}

function store(client: pg.Client): AlertStore {
  return supabaseAlertStore({ url: 'https://db.test', serviceRoleKey: 'sb_secret_test', fetch: rpcFetch(client) });
}

function deps(input: {
  store: AlertStore;
  resend: ReturnType<typeof fakeResend>;
  launches: readonly Launch[];
}): RunDeps {
  return {
    store: input.store,
    fetchLaunches: () => Promise.resolve({ launches: input.launches, skipped: [] }),
    sendEmail: (idempotencyKey, body) =>
      postToResend({ fetch: input.resend.fetch, apiKey: 're_test', idempotencyKey, body }),
    remainingSubrequests: () => 10_000,
    sleep: () => Promise.resolve(),
  };
}

async function statuses(): Promise<string[]> {
  const { rows } = await owner.query<{ status: string }>(`select status from public.alert_emails order by created_at`);
  return rows.map((row) => row.status);
}

const crew = testLaunch({ name: 'Crew-15', net: '2027-03-03T12:00:00Z', categories: ['crewed'] });
const starlink = testLaunch({ name: 'Starlink Group 17-2', net: '2027-03-02T04:00:00Z', categories: ['starlink'] });

describe('runAlerts against the real schema', () => {
  it('sends nothing more when the cron runs again the same day', async () => {
    await subscribe('a@example.com');
    const resend = fakeResend();
    const run = deps({ store: store(owner), resend, launches: [crew, starlink] });

    const first = await runAlerts(MARCH_1, CONFIG, run);
    const second = await runAlerts(new Date('2027-03-01T09:00:00Z'), CONFIG, run);

    expect(first).toMatchObject({ claimed: 1, sent: 1 });
    expect(second).toMatchObject({ claimed: 0, sent: 0, retried: 0 });
    expect(resend.deliveries).toHaveLength(1);
    expect(await statuses()).toEqual(['sent']);
  });

  it('resends the identical request after a crash between sending and recording, and Resend drops it', async () => {
    await subscribe('a@example.com');
    const resend = fakeResend();
    const real = store(owner);
    const crashing: AlertStore = {
      ...real,
      finishEmail: () => Promise.reject(new Error('worker killed after Resend accepted the email')),
    };

    await expect(runAlerts(MARCH_1, CONFIG, deps({ store: crashing, resend, launches: [crew] }))).rejects.toThrow(
      'worker killed',
    );
    expect(await statuses()).toEqual(['pending']);

    const rerun = await runAlerts(MARCH_1, CONFIG, deps({ store: real, resend, launches: [crew] }));
    expect(rerun).toMatchObject({ retried: 1, sent: 1, claimed: 0 });
    expect(resend.requests).toHaveLength(2);
    expect(resend.requests[1]).toEqual(resend.requests[0]);
    expect(resend.deliveries).toHaveLength(1);
    expect(await statuses()).toEqual(['sent']);
  });

  it('retries a dropped response with the same key without a second email', async () => {
    await subscribe('a@example.com');
    const resend = fakeResend();
    resend.failNext({ kind: 'network_after_send' });
    const report = await runAlerts(MARCH_1, CONFIG, deps({ store: store(owner), resend, launches: [crew] }));
    expect(report).toMatchObject({ sent: 1, unresolved: 0 });
    expect(resend.requests).toHaveLength(2);
    expect(resend.deliveries).toHaveLength(1);
  });

  it('sends an email left pending by failed attempts on the next run', async () => {
    await subscribe('a@example.com');
    const resend = fakeResend();
    resend.failNext({ kind: 'network_before_send' }, { kind: 'network_before_send' }, { kind: 'network_before_send' });
    const run = deps({ store: store(owner), resend, launches: [crew] });

    expect(await runAlerts(MARCH_1, CONFIG, run)).toMatchObject({ claimed: 1, unresolved: 1 });
    expect(resend.deliveries).toHaveLength(0);
    expect(await runAlerts(new Date('2027-03-01T03:00:00Z'), CONFIG, run)).toMatchObject({ retried: 1, sent: 1 });
    expect(resend.deliveries).toHaveLength(1);
  });

  it('sends one email per subscriber when two runs overlap', async () => {
    await Promise.all(['a', 'b', 'c', 'd'].map((name) => subscribe(`${name}@example.com`)));
    const resend = fakeResend();
    const [left, right] = [await db.connect(), await db.connect()];

    const reports: RunReport[] = await Promise.all([
      runAlerts(MARCH_1, CONFIG, deps({ store: store(left), resend, launches: [crew, starlink] })),
      runAlerts(MARCH_1, CONFIG, deps({ store: store(right), resend, launches: [crew, starlink] })),
    ]);

    const recipients = resend.deliveries.map((delivery) => delivery.payload.to[0]);
    expect([...recipients].sort()).toEqual(['a@example.com', 'b@example.com', 'c@example.com', 'd@example.com']);
    expect(reports.reduce((sum, report) => sum + report.claimed, 0)).toBe(4);
    // Both runs read every subscriber before either claimed, so the loser saw conflicts.
    expect(reports.reduce((sum, report) => sum + report.conflicts, 0)).toBeGreaterThan(0);
    expect(await statuses()).toEqual(['sent', 'sent', 'sent', 'sent']);
  });

  it('releases the launches of a rejected email so the next run sends them', async () => {
    await subscribe('a@example.com');
    const resend = fakeResend();
    resend.failNext({ kind: 'status', status: 422, name: 'validation_error' });
    const run = deps({ store: store(owner), resend, launches: [crew] });

    expect(await runAlerts(MARCH_1, CONFIG, run)).toMatchObject({ rejected: 1 });
    expect(await statuses()).toEqual(['rejected']);
    expect(await runAlerts(new Date('2027-03-02T00:30:00Z'), CONFIG, run)).toMatchObject({ sent: 1, retried: 0 });
    expect(resend.deliveries).toHaveLength(1);
    expect(resend.deliveries[0]?.payload.subject).toBe('Upcoming SpaceX launch: Crew-15');
  });

  it('never sends an email whose outcome is still unknown after 23 hours', async () => {
    await subscribe('a@example.com');
    const resend = fakeResend();
    resend.failNext({ kind: 'network_before_send' }, { kind: 'network_before_send' }, { kind: 'network_before_send' });
    const run = deps({ store: store(owner), resend, launches: [crew] });
    await runAlerts(MARCH_1, CONFIG, run);
    await owner.query(`update public.alert_emails set created_at = now() - interval '24 hours'`);

    const next = await runAlerts(new Date('2027-03-02T00:30:00Z'), CONFIG, run);
    expect(next).toMatchObject({ retried: 0, claimed: 0, sent: 0 });
    expect(resend.deliveries).toHaveLength(0);
    expect(await statuses()).toEqual(['expired']);
  });

  it('sends nothing after the subscriber unsubscribes', async () => {
    const token = await subscribe('a@example.com');
    await owner.query(`select public.unsubscribe($1)`, [token]);
    const resend = fakeResend();
    const report = await runAlerts(MARCH_1, CONFIG, deps({ store: store(owner), resend, launches: [crew] }));
    expect(report.claimed).toBe(0);
    expect(resend.requests).toHaveLength(0);
  });

  it('gives a weekly subscriber one digest a week across daily runs, and a daily one more', async () => {
    await subscribe('weekly@example.com', 'weekly');
    await subscribe('daily@example.com', 'daily');
    const launches = [0, 2, 4, 6, 8, 10, 12].map((offset) =>
      testLaunch({
        name: `Starlink ${String(offset)}`,
        net: new Date(Date.UTC(2027, 2, 9 + offset, 6)).toISOString(),
        categories: ['starlink'],
      }),
    );
    const resend = fakeResend();
    const run = deps({ store: store(owner), resend, launches });
    for (let day = 0; day < 14; day++) {
      await runAlerts(new Date(Date.UTC(2027, 2, 1 + day, 0, 30)), CONFIG, run);
    }

    const { rows } = await owner.query<{ email: string; days: string[] }>(
      `select s.email, array_agg(e.utc_day::text order by e.utc_day) as days
       from public.alert_emails e join public.subscribers s on s.id = e.subscriber_id
       group by s.email order by s.email`,
    );
    const daysByEmail = Object.fromEntries(rows.map((row) => [row.email, row.days]));
    expect(daysByEmail['weekly@example.com']).toEqual(['2027-03-01', '2027-03-08']);
    expect(daysByEmail['daily@example.com']?.length).toBeGreaterThan(2);
    expect(resend.deliveries).toHaveLength(rows.reduce((sum, row) => sum + row.days.length, 0));
  });
});
