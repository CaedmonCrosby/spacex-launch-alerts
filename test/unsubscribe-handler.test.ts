import { describe, expect, it, vi } from 'vitest';
import { handleUnsubscribe, type DeleteSubscriber } from '../functions/_lib/unsubscribe';

const TOKEN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJ_-01234';
const URL_WITH_TOKEN = `https://alerts.example/unsubscribe?token=${TOKEN}`;

function deleter(result: boolean | Error = true): DeleteSubscriber & ReturnType<typeof vi.fn> {
  return vi.fn((): Promise<boolean> => (result instanceof Error ? Promise.reject(result) : Promise.resolve(result)));
}

describe('handleUnsubscribe', () => {
  it.each(['GET', 'HEAD'])('shows a confirm page on %s and unsubscribes nobody', async (method) => {
    const remove = deleter();
    const response = await handleUnsubscribe(new Request(URL_WITH_TOKEN, { method }), remove);
    expect(response.status).toBe(200);
    expect(remove).not.toHaveBeenCalled();
    if (method === 'GET') {
      const html = await response.text();
      expect(html).toContain('<form method="post"');
      expect(html).toContain(`action="/unsubscribe?token=${TOKEN}"`);
    }
  });

  it('unsubscribes on the confirm button POST', async () => {
    const remove = deleter();
    const response = await handleUnsubscribe(new Request(URL_WITH_TOKEN, { method: 'POST' }), remove);
    expect(remove).toHaveBeenCalledWith(TOKEN);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("You're unsubscribed");
  });

  it('unsubscribes on the one-click POST a mail app sends from List-Unsubscribe', async () => {
    const remove = deleter();
    const response = await handleUnsubscribe(
      new Request(URL_WITH_TOKEN, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'List-Unsubscribe=One-Click',
      }),
      remove,
    );
    expect(remove).toHaveBeenCalledWith(TOKEN);
    expect(response.status).toBe(200);
  });

  it('says so when no subscription matches', async () => {
    const response = await handleUnsubscribe(new Request(URL_WITH_TOKEN, { method: 'POST' }), deleter(false));
    expect(response.status).toBe(404);
    expect(await response.text()).toContain('Link not found');
  });

  it('shows an error page when the database call fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const response = await handleUnsubscribe(
      new Request(URL_WITH_TOKEN, { method: 'POST' }),
      deleter(new Error('Supabase responded 503')),
    );
    expect(response.status).toBe(502);
    expect(await response.text()).toContain('Something went wrong');
  });

  it('shows an error page when the database is not configured', async () => {
    const response = await handleUnsubscribe(new Request(URL_WITH_TOKEN, { method: 'POST' }), null);
    expect(response.status).toBe(500);
  });

  it('asks for the email link when there is no token, with no email form', async () => {
    const remove = deleter();
    const response = await handleUnsubscribe(new Request('https://alerts.example/unsubscribe'), remove);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('Open the unsubscribe link at the bottom of any alert email.');
    expect(html).not.toContain('type="email"');
    expect(remove).not.toHaveBeenCalled();
  });

  it('treats a malformed token like a missing one, even on POST', async () => {
    const remove = deleter();
    const response = await handleUnsubscribe(
      new Request('https://alerts.example/unsubscribe?token=short', { method: 'POST' }),
      remove,
    );
    expect(response.status).toBe(400);
    expect(remove).not.toHaveBeenCalled();
  });

  it.each(['PUT', 'DELETE', 'OPTIONS'])('refuses %s', async (method) => {
    const remove = deleter();
    const response = await handleUnsubscribe(new Request(URL_WITH_TOKEN, { method }), remove);
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toBe('GET, HEAD, POST');
    expect(remove).not.toHaveBeenCalled();
  });

  it('keeps the token out of caches, search engines and Referer headers', async () => {
    const response = await handleUnsubscribe(new Request(URL_WITH_TOKEN), deleter());
    expect(Object.fromEntries(response.headers)).toMatchObject({
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      'x-robots-tag': 'noindex',
      'content-type': 'text/html; charset=utf-8',
    });
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });
});
