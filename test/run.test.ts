import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmailAddress, UnsubscribeToken } from '../shared/preferences';
import type { UtcDay } from '../daily-worker/src/days';
import type { Launch } from '../daily-worker/src/launch-library';
import { postToResend } from '../daily-worker/src/resend';
import { runAlerts, SEND_INTERVAL_MS, SUBSCRIBER_PAGE_SIZE, type RunDeps } from '../daily-worker/src/run';
import type { AlertClaim, AlertEmailId, AlertStore, Subscriber, SubscriberId } from '../daily-worker/src/store';
import { fakeResend, type Delivery } from './fake-resend';
import { testLaunch } from './launches';

const NOW = new Date('2027-03-01T00:30:00Z');
const CONFIG = {
  siteUrl: 'https://alerts.example',
  fromEmail: 'Alerts <alerts@example.com>',
  postalAddress: '1 Example St\nSpringfield, ST 00000',
};

function subscriber(n: number, overrides: Partial<Subscriber> = {}): Subscriber {
  return {
    id: `00000000-0000-4000-9000-${String(n).padStart(12, '0')}` as SubscriberId,
    email: `person${String(n)}@example.com` as EmailAddress,
    preferences: { frequency: 'daily', launchTypes: { kind: 'all' } },
    unsubscribeToken: `${'u'.repeat(40)}${String(n).padStart(3, '0')}` as UnsubscribeToken,
    history: { lastDigestDay: null, notifiedLaunchIds: new Set() },
    ...overrides,
  };
}

/** Enough of the store for orchestration tests; the SQL is tested against Postgres. */
function memoryStore(subscribers: readonly Subscriber[]) {
  const claims: (AlertClaim & { id: AlertEmailId })[] = [];
  const finished = new Map<AlertEmailId, string>();
  const store: AlertStore = {
    takePendingEmails: () => Promise.resolve([]),
    listSubscribers: ({ after, limit }) => {
      const rest = subscribers.filter((row) => after === null || row.id > after).slice(0, limit);
      return Promise.resolve({ subscribers: rest, invalid: [], lastId: rest.at(-1)?.id ?? null, rowCount: rest.length });
    },
    claimEmail: (claim) => {
      const id = `00000000-0000-4000-a000-${String(claims.length + 1).padStart(12, '0')}` as AlertEmailId;
      claims.push({ ...claim, id });
      return Promise.resolve(id);
    },
    finishEmail: (id, outcome) => {
      finished.set(id, outcome.status);
      return Promise.resolve();
    },
  };
  return { store, claims, finished };
}

function deps(input: {
  store: AlertStore;
  launches: readonly Launch[];
  resend: ReturnType<typeof fakeResend>;
  budget?: number;
}): RunDeps & { sleeps: number[] } {
  const sleeps: number[] = [];
  let used = 0;
  const counted = <A extends unknown[], R>(call: (...args: A) => Promise<R>) => (...args: A): Promise<R> => {
    used++;
    return call(...args);
  };
  return {
    store: {
      takePendingEmails: counted(input.store.takePendingEmails),
      listSubscribers: counted(input.store.listSubscribers),
      claimEmail: counted(input.store.claimEmail),
      finishEmail: counted(input.store.finishEmail),
    },
    fetchLaunches: counted(() => Promise.resolve({ launches: input.launches, skipped: [] })),
    sendEmail: (idempotencyKey, body) => {
      used++;
      return postToResend({ fetch: input.resend.fetch, apiKey: 'k', idempotencyKey, body });
    },
    remainingSubrequests: () => (input.budget ?? 10_000) - used,
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
    sleeps,
  };
}

const crew = testLaunch({ name: 'Crew-15', net: '2027-03-03T12:00:00Z', categories: ['crewed'] });
const starlink = testLaunch({ name: 'Starlink Group 17-2', net: '2027-03-02T04:00:00Z', categories: ['starlink'] });

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('runAlerts', () => {
  it('sends one digest per subscriber with the unsubscribe link, headers and postal address', async () => {
    const { store, claims, finished } = memoryStore([subscriber(1)]);
    const resend = fakeResend();
    const report = await runAlerts(NOW, CONFIG, deps({ store, launches: [crew, starlink], resend }));

    expect(report).toMatchObject({ claimed: 1, sent: 1, unresolved: 0, stoppedBecause: null });
    expect(claims[0]).toMatchObject({ kind: 'digest', day: '2027-03-01', expectedLastDigestDay: null });
    expect(claims[0]?.launchIds).toEqual([starlink.id, crew.id]);
    expect(finished.get(claims[0]?.id as AlertEmailId)).toBe('sent');

    const [delivery] = resend.deliveries as [Delivery];
    const link = `https://alerts.example/unsubscribe?token=${subscriber(1).unsubscribeToken}`;
    expect(delivery.idempotencyKey).toBe(claims[0]?.id);
    expect(delivery.body).toBe(claims[0]?.requestBody);
    expect(delivery.payload.to).toEqual(['person1@example.com']);
    expect(delivery.payload.headers).toEqual({
      'List-Unsubscribe': `<${link}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    });
    expect(delivery.payload.html).toContain(`href="${link}"`);
    expect(delivery.payload.html).toContain('1 Example St<br>Springfield, ST 00000');
    expect(delivery.payload.text).toContain(link);
    expect(delivery.payload.text).toContain('1 Example St');
  });

  it('sends nothing when no launch matches', async () => {
    const { store, claims } = memoryStore([
      subscriber(1, { preferences: { frequency: 'daily', launchTypes: { kind: 'some', categories: ['artemis'] } } }),
    ]);
    const resend = fakeResend();
    const report = await runAlerts(NOW, CONFIG, deps({ store, launches: [crew, starlink], resend }));
    expect(report.claimed).toBe(0);
    expect(claims).toEqual([]);
    expect(resend.requests).toEqual([]);
  });

  it('retries an unknown outcome with the same key and body, waiting between attempts', async () => {
    const { store, claims, finished } = memoryStore([subscriber(1)]);
    const resend = fakeResend();
    resend.failNext(
      { kind: 'status', status: 500, name: 'internal_server_error' },
      { kind: 'status', status: 429, name: 'rate_limit_exceeded', retryAfter: 3 },
    );
    const run = deps({ store, launches: [crew], resend });
    const report = await runAlerts(NOW, CONFIG, run);

    expect(report).toMatchObject({ sent: 1, unresolved: 0 });
    expect(resend.requests).toHaveLength(3);
    expect(new Set(resend.requests.map((request) => request.idempotencyKey))).toEqual(new Set([claims[0]?.id]));
    expect(new Set(resend.requests.map((request) => request.body)).size).toBe(1);
    expect(run.sleeps).toEqual([1000, SEND_INTERVAL_MS, 3000, SEND_INTERVAL_MS]);
    expect(finished.get(claims[0]?.id as AlertEmailId)).toBe('sent');
  });

  it('leaves the email pending after three unknown outcomes', async () => {
    const { store, finished } = memoryStore([subscriber(1)]);
    const resend = fakeResend();
    resend.failNext({ kind: 'network_before_send' }, { kind: 'network_before_send' }, { kind: 'network_before_send' });
    const report = await runAlerts(NOW, CONFIG, deps({ store, launches: [crew], resend }));
    expect(report).toMatchObject({ claimed: 1, sent: 0, unresolved: 1 });
    expect(finished.size).toBe(0);
  });

  it('records a rejection so the launches are released', async () => {
    const { store, claims, finished } = memoryStore([subscriber(1)]);
    const resend = fakeResend();
    resend.failNext({ kind: 'status', status: 422, name: 'validation_error' });
    const report = await runAlerts(NOW, CONFIG, deps({ store, launches: [crew], resend }));
    expect(report).toMatchObject({ rejected: 1, sent: 0 });
    expect(finished.get(claims[0]?.id as AlertEmailId)).toBe('rejected');
  });

  it('stops the run when Resend refuses the API key', async () => {
    const { store, claims } = memoryStore([subscriber(1), subscriber(2)]);
    const resend = fakeResend();
    resend.failNext({ kind: 'status', status: 401, name: 'missing_api_key' });
    const report = await runAlerts(NOW, CONFIG, deps({ store, launches: [crew], resend }));
    expect(report).toMatchObject({ claimed: 1, unresolved: 1, stoppedBecause: 'Resend refused the API key (401)' });
    expect(claims).toHaveLength(1);
    expect(resend.requests).toHaveLength(1);
  });

  it('stops claiming before the subrequest limit so no claimed email is stranded', async () => {
    const { store, claims } = memoryStore([subscriber(1), subscriber(2), subscriber(3)]);
    const resend = fakeResend();
    // 3 setup calls, then 3 calls per email: room for two emails.
    const report = await runAlerts(NOW, CONFIG, deps({ store, launches: [crew], resend, budget: 9 }));
    expect(report).toMatchObject({ claimed: 2, sent: 2, unresolved: 0, stoppedBecause: 'subrequest limit reached' });
    expect(claims.map((claim) => claim.subscriberId)).toEqual([subscriber(1).id, subscriber(2).id]);
  });

  it('reads every page of subscribers', async () => {
    const everyone = Array.from({ length: SUBSCRIBER_PAGE_SIZE + 2 }, (_, index) => subscriber(index + 1));
    const { store, claims } = memoryStore(everyone);
    const report = await runAlerts(NOW, CONFIG, deps({ store, launches: [crew], resend: fakeResend() }));
    expect(report.sent).toBe(everyone.length);
    expect(new Set(claims.map((claim) => claim.subscriberId)).size).toBe(everyone.length);
  });

  it('sends an early alert between digests with the expected digest day for the claim', async () => {
    const lastDigestDay = '2027-02-27' as UtcDay;
    const { store, claims } = memoryStore([
      subscriber(1, {
        preferences: { frequency: 'weekly', launchTypes: { kind: 'all' } },
        history: { lastDigestDay, notifiedLaunchIds: new Set() },
      }),
    ]);
    const resend = fakeResend();
    await runAlerts(NOW, CONFIG, deps({ store, launches: [crew], resend }));
    expect(claims[0]).toMatchObject({ kind: 'early', expectedLastDigestDay: lastDigestDay });
    expect(resend.deliveries[0]?.payload.subject).toBe('Launch alert: Crew-15 lifts off Wed, Mar 3');
  });
});
