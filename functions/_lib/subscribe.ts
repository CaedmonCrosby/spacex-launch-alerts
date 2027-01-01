import { z } from 'zod';
import {
  parseEmail,
  parsePreferences,
  type EmailAddress,
  type Preferences,
  type UnsubscribeToken,
} from '../../shared/preferences';

export type SaveSubscriber = (input: {
  readonly email: EmailAddress;
  readonly preferences: Preferences;
  readonly newToken: UnsubscribeToken;
}) => Promise<void>;

const MAX_BODY_BYTES = 4096;

const requestSchema = z.object({
  email: z.unknown(),
  frequency: z.unknown(),
  launch_types: z.unknown(),
});

/**
 * Takes the signup form's JSON. New and existing addresses get the same
 * response, so the form doesn't reveal who is subscribed. `saveSubscriber` is
 * null when the database is not configured.
 */
export async function handleSubscribe(
  request: Request,
  saveSubscriber: SaveSubscriber | null,
  newToken: () => UnsubscribeToken = randomUnsubscribeToken,
): Promise<Response> {
  if (!(request.headers.get('Content-Type') ?? '').startsWith('application/json')) {
    return json({ error: 'Send the form as JSON.' }, 415);
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    return json({ error: 'The request is too large.' }, 413);
  }

  const body = requestSchema.safeParse(parseJson(text));
  if (!body.success) return json({ error: 'Send the form as JSON.' }, 400);

  const email = parseEmail(body.data.email);
  if (!email.ok) return json({ error: email.error }, 400);
  const preferences = parsePreferences({
    frequency: body.data.frequency,
    launchTypes: body.data.launch_types,
  });
  if (!preferences.ok) return json({ error: preferences.error }, 400);

  if (saveSubscriber === null) {
    return json({ error: "We couldn't save your subscription. Try again later." }, 500);
  }
  try {
    await saveSubscriber({ email: email.value, preferences: preferences.value, newToken: newToken() });
  } catch (error) {
    console.error('Saving subscriber failed', error);
    return json({ error: "We couldn't save your subscription. Try again in a few minutes." }, 502);
  }
  return json({ success: true, message: 'Subscription saved.' }, 200);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

/** 32 random bytes as base64url without padding, which is 43 characters. */
export function randomUnsubscribeToken(): UnsubscribeToken {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const base64 = btoa(String.fromCharCode(...bytes));
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') as UnsubscribeToken;
}
