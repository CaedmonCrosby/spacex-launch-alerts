import type { Category, Frequency, LaunchType } from '../shared/preferences';

/** Kept equal to IMPORTANT_CATEGORIES in shared/preferences.ts by test/site-subscribe.test.ts. */
export const IMPORTANT_TYPES: readonly Category[] = ['starship', 'crewed', 'artemis'];

/** The server's refusal for this combination, word for word, so both read the same. */
export const IMPORTANT_ONLY_PROBLEM =
  'Only important launches covers Starship, crewed and Artemis launches. Choose at least one of those types, or choose All.';

/** Kept equal to EMAIL_PATTERN in shared/preferences.ts by test/site-subscribe.test.ts. */
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The same messages parseEmail returns, checked before the request is sent. */
export function emailProblem(value: string): string | null {
  const email = value.trim();
  if (email === '') return 'Enter your email address.';
  return email.length <= 254 && EMAIL_PATTERN.test(email) ? null : 'Enter a valid email address.';
}

export interface SubscribeRequest {
  readonly email: string;
  readonly frequency: string;
  readonly launch_types: readonly string[];
}

/** Builds the JSON body /subscribe expects. No boxes ticked means every launch. */
export function subscribeRequest(form: FormData): SubscribeRequest {
  const email = form.get('email');
  const frequency = form.get('frequency');
  const types = form.getAll('launch_types').filter((value) => typeof value === 'string');
  return {
    email: typeof email === 'string' ? email.trim() : '',
    frequency: typeof frequency === 'string' ? frequency : 'daily',
    launch_types: types.length === 0 ? ['all'] : types,
  };
}

/** The same rule parsePreferences applies: Only important needs an important type or All. */
export function importantOnlyProblem(frequency: string, types: readonly string[]): string | null {
  if ((frequency as Frequency) !== 'important_only') return null;
  if (types.length === 0) return null;
  const chosen = new Set(types as readonly LaunchType[]);
  if (chosen.has('all') || IMPORTANT_TYPES.some((type) => chosen.has(type))) return null;
  return IMPORTANT_ONLY_PROBLEM;
}

/** What to tell the person when /subscribe does not answer with success. */
export function failureText(status: number | null, body: unknown): string {
  if (status === null) {
    return 'Your request did not reach the server. Check your connection and try again.';
  }
  if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string' && body.error.trim() !== '') {
    return body.error;
  }
  return `The server answered with HTTP ${status} and did not save your choices. Try again in a few minutes.`;
}
