import { describe, expect, it, vi } from 'vitest';
import { callRpc, PostgrestError } from '../shared/postgrest';
import { deleteSubscriber, saveSubscriber } from '../shared/subscriptions';
import type { EmailAddress, UnsubscribeToken } from '../shared/preferences';
import { supabaseAlertStore, type AlertEmailId, type SubscriberId } from '../daily-worker/src/store';
import type { LaunchId } from '../daily-worker/src/launch-library';
import type { UtcDay } from '../daily-worker/src/days';

const SUBSCRIBER = '11111111-1111-4111-8111-111111111111' as SubscriberId;
const LAUNCH = '22222222-2222-4222-8222-222222222222' as LaunchId;
const EMAIL = '33333333-3333-4333-8333-333333333333' as AlertEmailId;
const TOKEN = 'a'.repeat(43) as UnsubscribeToken;

function recordingFetch(response: unknown, status = 200) {
  return vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() =>
    Promise.resolve(
      response === undefined ? new Response(null, { status: 204 }) : Response.json(response, { status }),
    ),
  );
}

function config(fetch: ReturnType<typeof recordingFetch>, serviceRoleKey = 'sb_secret_abc') {
  return { url: 'https://project.supabase.co', serviceRoleKey, fetch };
}

function sent(fetch: ReturnType<typeof recordingFetch>): { url: string; headers: Headers; body: unknown } {
  const [url, init] = fetch.mock.calls[0] ?? [];
  return {
    url: url ?? '',
    headers: new Headers(init?.headers),
    body: JSON.parse(typeof init?.body === 'string' ? init.body : 'null'),
  };
}

describe('callRpc', () => {
  it('sends a secret key as apikey only', async () => {
    const fetch = recordingFetch(true);
    await callRpc(config(fetch), 'unsubscribe', { p_token: TOKEN });
    const request = sent(fetch);
    expect(request.url).toBe('https://project.supabase.co/rest/v1/rpc/unsubscribe');
    expect(request.headers.get('apikey')).toBe('sb_secret_abc');
    expect(request.headers.get('Authorization')).toBeNull();
  });

  it('also sends a legacy service_role JWT as a bearer token', async () => {
    const fetch = recordingFetch(true);
    await callRpc(config(fetch, 'eyJhbGciOi.payload.sig'), 'unsubscribe', {});
    expect(sent(fetch).headers.get('Authorization')).toBe('Bearer eyJhbGciOi.payload.sig');
  });

  it('throws on an error status and returns null for no content', async () => {
    await expect(callRpc(config(recordingFetch({ message: 'boom' }, 500)), 'x', {})).rejects.toBeInstanceOf(
      PostgrestError,
    );
    await expect(callRpc(config(recordingFetch(undefined)), 'x', {})).resolves.toBeNull();
  });
});

describe('subscription calls', () => {
  it('stores launch types the way the schema expects', async () => {
    const fetch = recordingFetch(undefined);
    await saveSubscriber(config(fetch), {
      email: 'a@example.com' as EmailAddress,
      preferences: { frequency: 'weekly', launchTypes: { kind: 'all' } },
      newToken: TOKEN,
    });
    expect(sent(fetch).body).toEqual({
      p_email: 'a@example.com',
      p_frequency: 'weekly',
      p_launch_types: ['all'],
      p_unsubscribe_token: TOKEN,
    });
  });

  it('reads whether an unsubscribe matched', async () => {
    await expect(deleteSubscriber(config(recordingFetch(false)), TOKEN)).resolves.toBe(false);
    await expect(deleteSubscriber(config(recordingFetch('yes')), TOKEN)).rejects.toThrow();
  });
});

describe('supabaseAlertStore', () => {
  it('parses subscriber rows and reports invalid ones without dropping the page', async () => {
    const fetch = recordingFetch([
      {
        id: SUBSCRIBER,
        email: 'a@example.com',
        frequency: 'every_3_days',
        launch_types: ['starship', 'crewed'],
        unsubscribe_token: TOKEN,
        last_digest_day: '2027-01-01',
        notified_launch_ids: [LAUNCH],
      },
      {
        id: '44444444-4444-4444-8444-444444444444',
        email: 'b@example.com',
        frequency: 'important_only',
        launch_types: ['starlink'],
        unsubscribe_token: TOKEN,
        last_digest_day: null,
        notified_launch_ids: [],
      },
    ]);
    const page = await supabaseAlertStore(config(fetch)).listSubscribers({
      launchIds: [LAUNCH],
      after: null,
      limit: 500,
    });
    expect(sent(fetch).body).toEqual({ p_launch_ids: [LAUNCH], p_after: null, p_limit: 500 });
    expect(page.subscribers).toEqual([
      {
        id: SUBSCRIBER,
        email: 'a@example.com',
        preferences: { frequency: 'every_3_days', launchTypes: { kind: 'some', categories: ['starship', 'crewed'] } },
        unsubscribeToken: TOKEN,
        history: { lastDigestDay: '2027-01-01', notifiedLaunchIds: new Set([LAUNCH]) },
      },
    ]);
    expect(page.invalid).toEqual([{ id: '44444444-4444-4444-8444-444444444444', reason: 'preferences' }]);
    expect(page).toMatchObject({ lastId: '44444444-4444-4444-8444-444444444444', rowCount: 2 });
  });

  it('sends claims with every field and reads a conflict as null', async () => {
    const fetch = recordingFetch(null);
    const id = await supabaseAlertStore(config(fetch)).claimEmail({
      subscriberId: SUBSCRIBER,
      expectedLastDigestDay: null,
      kind: 'early',
      day: '2027-01-02' as UtcDay,
      launchIds: [LAUNCH],
      requestBody: '{}',
    });
    expect(id).toBeNull();
    expect(sent(fetch).body).toEqual({
      p_subscriber_id: SUBSCRIBER,
      p_expected_last_digest_day: null,
      p_kind: 'early',
      p_utc_day: '2027-01-02',
      p_launch_ids: [LAUNCH],
      p_request_body: '{}',
    });
  });

  it('records outcomes', async () => {
    const fetch = recordingFetch(undefined);
    await supabaseAlertStore(config(fetch)).finishEmail(EMAIL, { status: 'sent', resendId: 're_1' });
    expect(sent(fetch).body).toEqual({ p_email_id: EMAIL, p_status: 'sent', p_resend_id: 're_1' });
  });
});
