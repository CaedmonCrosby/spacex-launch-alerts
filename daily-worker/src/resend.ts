import { z } from 'zod';
import type { Fetch } from '../../shared/http';
import type { EmailAddress } from '../../shared/preferences';
import type { RenderedEmail } from './email';

export const RESEND_EMAILS_URL = 'https://api.resend.com/emails';

/**
 * The exact JSON sent to Resend. A retry must send this string unchanged,
 * because Resend rejects a reused idempotency key whose body differs.
 */
export function resendRequestBody(input: {
  readonly from: string;
  readonly to: EmailAddress;
  readonly email: RenderedEmail;
  readonly unsubscribeUrl: string;
}): string {
  return JSON.stringify({
    from: input.from,
    to: [input.to],
    subject: input.email.subject,
    html: input.email.html,
    text: input.email.text,
    headers: {
      'List-Unsubscribe': `<${input.unsubscribeUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  });
}

export type SendResult =
  | { readonly kind: 'sent'; readonly resendId: string | null }
  /** Resend refused this body. Sending it again won't change that. */
  | { readonly kind: 'rejected'; readonly status: number; readonly detail: string }
  /** The email may or may not have gone out. Retry with the same key and body. */
  | {
      readonly kind: 'unknown';
      readonly status: number | null;
      readonly detail: string;
      readonly retryAfterSeconds: number | null;
    };

const REJECTED_STATUSES = new Set([400, 422]);

export async function postToResend(input: {
  readonly fetch: Fetch;
  readonly apiKey: string;
  readonly idempotencyKey: string;
  readonly body: string;
}): Promise<SendResult> {
  let response: Response;
  try {
    response = await input.fetch(RESEND_EMAILS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': input.idempotencyKey,
      },
      body: input.body,
    });
  } catch (error) {
    return { kind: 'unknown', status: null, detail: String(error), retryAfterSeconds: null };
  }

  const json = parseJson(await response.text().catch(() => ''));
  if (response.ok) {
    const sent = z.object({ id: z.string().min(1) }).safeParse(json);
    return { kind: 'sent', resendId: sent.success ? sent.data.id : null };
  }

  // Resend error names, such as validation_error, carry no recipient data.
  const errorName = z.object({ name: z.string() }).safeParse(json);
  const detail = errorName.success ? errorName.data.name.slice(0, 100) : 'no error name';
  if (REJECTED_STATUSES.has(response.status)) {
    return { kind: 'rejected', status: response.status, detail };
  }
  const retryAfter = Number(response.headers.get('retry-after'));
  return {
    kind: 'unknown',
    status: response.status,
    detail,
    retryAfterSeconds: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
  };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}
