import { describe, expect, it } from 'vitest';
import type { EmailAddress } from '../shared/preferences';
import { postToResend, resendRequestBody } from '../daily-worker/src/resend';
import { fakeResend } from './fake-resend';

const UNSUBSCRIBE = 'https://alerts.example/unsubscribe?token=abc';

function body(): string {
  return resendRequestBody({
    from: 'Alerts <alerts@example.com>',
    to: 'someone@example.com' as EmailAddress,
    email: { subject: 'Subject', html: '<p>Hi</p>', text: 'Hi' },
    unsubscribeUrl: UNSUBSCRIBE,
  });
}

describe('resendRequestBody', () => {
  it('adds one-click unsubscribe headers and both HTML and text parts', () => {
    expect(JSON.parse(body())).toEqual({
      from: 'Alerts <alerts@example.com>',
      to: ['someone@example.com'],
      subject: 'Subject',
      html: '<p>Hi</p>',
      text: 'Hi',
      headers: {
        'List-Unsubscribe': `<${UNSUBSCRIBE}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    });
  });
});

describe('postToResend', () => {
  it('sends the body unchanged with the idempotency key and API key', async () => {
    const resend = fakeResend();
    let headers = new Headers();
    const result = await postToResend({
      fetch: (url, init) => {
        headers = new Headers(init?.headers);
        return resend.fetch(url, init);
      },
      apiKey: 're_test_key',
      idempotencyKey: 'email-1',
      body: body(),
    });
    expect(result).toEqual({ kind: 'sent', resendId: 're_1' });
    expect(resend.requests[0]).toEqual({ idempotencyKey: 'email-1', body: body() });
    expect(headers.get('Authorization')).toBe('Bearer re_test_key');
  });

  it.each([400, 422])('treats %s as a rejection of this email', async (status) => {
    const resend = fakeResend();
    resend.failNext({ kind: 'status', status, name: 'validation_error' });
    const result = await postToResend({ fetch: resend.fetch, apiKey: 'k', idempotencyKey: 'e', body: body() });
    expect(result).toEqual({ kind: 'rejected', status, detail: 'validation_error' });
  });

  it.each([
    [401, 'missing_api_key'],
    [403, 'invalid_api_key'],
    [409, 'concurrent_idempotent_requests'],
    [500, 'internal_server_error'],
  ])('treats %s as an unknown outcome to retry', async (status, name) => {
    const resend = fakeResend();
    resend.failNext({ kind: 'status', status, name });
    const result = await postToResend({ fetch: resend.fetch, apiKey: 'k', idempotencyKey: 'e', body: body() });
    expect(result).toEqual({ kind: 'unknown', status, detail: name, retryAfterSeconds: null });
  });

  it('passes on Retry-After for rate limits', async () => {
    const resend = fakeResend();
    resend.failNext({ kind: 'status', status: 429, name: 'rate_limit_exceeded', retryAfter: 2 });
    const result = await postToResend({ fetch: resend.fetch, apiKey: 'k', idempotencyKey: 'e', body: body() });
    expect(result).toMatchObject({ kind: 'unknown', status: 429, retryAfterSeconds: 2 });
  });

  it('treats a network failure as unknown, since the email may have gone out', async () => {
    const resend = fakeResend();
    resend.failNext({ kind: 'network_after_send' });
    const result = await postToResend({ fetch: resend.fetch, apiKey: 'k', idempotencyKey: 'e', body: body() });
    expect(result).toMatchObject({ kind: 'unknown', status: null });
    expect(resend.deliveries).toHaveLength(1);
  });
});
