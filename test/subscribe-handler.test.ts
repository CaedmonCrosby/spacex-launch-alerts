import { describe, expect, it, vi } from 'vitest';
import { handleSubscribe, randomUnsubscribeToken, type SaveSubscriber } from '../functions/_lib/subscribe';
import { isUnsubscribeToken, type UnsubscribeToken } from '../shared/preferences';

const TOKEN = 'T'.repeat(43) as UnsubscribeToken;

function post(body: unknown, contentType = 'application/json'): Request {
  return new Request('https://alerts.example/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': contentType },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function saver(error?: Error): SaveSubscriber & ReturnType<typeof vi.fn> {
  return vi.fn((): Promise<void> => (error === undefined ? Promise.resolve() : Promise.reject(error)));
}

describe('handleSubscribe', () => {
  it('saves the parsed form and answers the same way for any address', async () => {
    const save = saver();
    const response = await handleSubscribe(
      post({ email: '  Someone@Example.COM ', frequency: 'weekly', launch_types: ['starlink', 'starship', 'starlink'] }),
      save,
      () => TOKEN,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, message: 'Subscription saved.' });
    expect(save).toHaveBeenCalledWith({
      email: 'someone@example.com',
      preferences: { frequency: 'weekly', launchTypes: { kind: 'some', categories: ['starship', 'starlink'] } },
      newToken: TOKEN,
    });
  });

  it('refuses important_only with no important type, with the form message', async () => {
    const save = saver();
    const response = await handleSubscribe(
      post({ email: 'a@example.com', frequency: 'important_only', launch_types: ['starlink'] }),
      save,
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error:
        'Only important launches covers Starship, crewed and Artemis launches. Choose at least one of those types, or choose All.',
    });
    expect(save).not.toHaveBeenCalled();
  });

  it.each([
    ['a bad email', { email: 'nope', frequency: 'daily', launch_types: ['all'] }, 'Enter a valid email address.'],
    ['an unknown frequency', { email: 'a@example.com', frequency: 'hourly', launch_types: ['all'] }, 'Choose how often you want email.'],
    ['no launch types', { email: 'a@example.com', frequency: 'daily', launch_types: [] }, 'Choose at least one launch type.'],
    ['an unknown launch type', { email: 'a@example.com', frequency: 'daily', launch_types: ['dragon'] }, 'Choose at least one launch type.'],
  ])('refuses %s', async (_label, body, error) => {
    const save = saver();
    const response = await handleSubscribe(post(body), save);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error });
    expect(save).not.toHaveBeenCalled();
  });

  it('refuses bodies that are not JSON, not an object, or too large', async () => {
    expect((await handleSubscribe(post('email=a@example.com', 'application/x-www-form-urlencoded'), saver())).status).toBe(415);
    expect((await handleSubscribe(post('{not json'), saver())).status).toBe(400);
    expect((await handleSubscribe(post('"a@example.com"'), saver())).status).toBe(400);
    expect((await handleSubscribe(post({ email: 'a@example.com', padding: 'x'.repeat(5000) }), saver())).status).toBe(413);
  });

  it('reports a database failure without details', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const response = await handleSubscribe(
      post({ email: 'a@example.com', frequency: 'daily', launch_types: ['all'] }),
      saver(new Error('Supabase responded 500')),
    );
    expect(response.status).toBe(502);
    expect(JSON.stringify(await response.json())).not.toContain('Supabase');
  });

  it('fails when the database is not configured', async () => {
    const response = await handleSubscribe(post({ email: 'a@example.com', frequency: 'daily', launch_types: ['all'] }), null);
    expect(response.status).toBe(500);
  });
});

describe('randomUnsubscribeToken', () => {
  it('makes distinct 43-character URL-safe tokens', () => {
    const tokens = new Set(Array.from({ length: 50 }, randomUnsubscribeToken));
    expect(tokens.size).toBe(50);
    for (const token of tokens) expect(isUnsubscribeToken(token)).toBe(true);
  });
});
