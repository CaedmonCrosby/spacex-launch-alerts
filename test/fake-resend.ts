import type { Fetch } from '../shared/http';
import { RESEND_EMAILS_URL } from '../daily-worker/src/resend';

export type ResendFailure =
  | { readonly kind: 'status'; readonly status: number; readonly name: string; readonly retryAfter?: number }
  /** The request never reached Resend. */
  | { readonly kind: 'network_before_send' }
  /** Resend sent the email, then the connection dropped before the response. */
  | { readonly kind: 'network_after_send' };

export interface Delivery {
  readonly idempotencyKey: string;
  readonly body: string;
  readonly payload: {
    readonly to: readonly string[];
    readonly subject: string;
    readonly html: string;
    readonly text: string;
    readonly headers: Record<string, string>;
  };
}

/**
 * Models Resend's documented idempotency: a repeated key with the same body
 * returns the first response without sending again, and a repeated key with a
 * different body is refused with 409.
 */
export function fakeResend(): {
  readonly fetch: Fetch;
  readonly deliveries: Delivery[];
  readonly requests: { idempotencyKey: string; body: string }[];
  failNext(...failures: ResendFailure[]): void;
} {
  const deliveries: Delivery[] = [];
  const requests: { idempotencyKey: string; body: string }[] = [];
  const byKey = new Map<string, { body: string; id: string }>();
  const failures: ResendFailure[] = [];

  const fetch: Fetch = (url, init) => {
    if (url !== RESEND_EMAILS_URL) throw new Error(`unexpected URL ${url}`);
    const headers = new Headers(init?.headers);
    const idempotencyKey = headers.get('Idempotency-Key') ?? '';
    const body = typeof init?.body === 'string' ? init.body : '';
    requests.push({ idempotencyKey, body });

    const failure = failures.shift();
    if (failure?.kind === 'network_before_send') return Promise.reject(new TypeError('fetch failed'));
    if (failure?.kind === 'status') {
      return Promise.resolve(
        Response.json(
          { statusCode: failure.status, name: failure.name, message: 'fake failure' },
          {
            status: failure.status,
            headers: failure.retryAfter === undefined ? {} : { 'retry-after': String(failure.retryAfter) },
          },
        ),
      );
    }

    const previous = byKey.get(idempotencyKey);
    if (previous !== undefined) {
      if (previous.body !== body) {
        return Promise.resolve(
          Response.json({ statusCode: 409, name: 'invalid_idempotent_request' }, { status: 409 }),
        );
      }
      return Promise.resolve(Response.json({ id: previous.id }));
    }

    const id = `re_${String(deliveries.length + 1)}`;
    byKey.set(idempotencyKey, { body, id });
    deliveries.push({ idempotencyKey, body, payload: JSON.parse(body) as Delivery['payload'] });
    if (failure?.kind === 'network_after_send') return Promise.reject(new TypeError('connection reset'));
    return Promise.resolve(Response.json({ id }));
  };

  return {
    fetch,
    deliveries,
    requests,
    failNext: (...next) => failures.push(...next),
  };
}
