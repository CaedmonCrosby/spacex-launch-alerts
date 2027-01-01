import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  EMAIL_PATTERN as SHARED_EMAIL_PATTERN,
  FREQUENCIES,
  IMPORTANT_CATEGORIES,
  LAUNCH_TYPES,
  parseEmail,
  parsePreferences,
} from '../shared/preferences';
import {
  EMAIL_PATTERN,
  IMPORTANT_TYPES,
  emailProblem,
  failureText,
  importantOnlyProblem,
  subscribeRequest,
} from '../site/subscribe';

function subsets<T>(items: readonly T[]): T[][] {
  return items.reduce<T[][]>((all, item) => [...all, ...all.map((set) => [...set, item])], [[]]);
}

describe('site/subscribe stays in step with shared/preferences', () => {
  it('uses the same important types and email pattern', () => {
    expect([...IMPORTANT_TYPES].sort()).toEqual([...IMPORTANT_CATEGORIES].sort());
    expect(EMAIL_PATTERN.source).toBe(SHARED_EMAIL_PATTERN.source);
  });

  it('refuses exactly the combinations the server refuses, with the same words', () => {
    for (const frequency of FREQUENCIES) {
      for (const types of subsets(LAUNCH_TYPES).filter((set) => set.length > 0)) {
        const server = parsePreferences({ frequency, launchTypes: types });
        const client = importantOnlyProblem(frequency, types);
        expect(client, `${frequency} ${types.join(',')}`).toBe(server.ok ? null : server.error);
      }
    }
  });

  it('agrees with parseEmail on which addresses are valid', () => {
    for (const value of ['a@b.co', ' Someone@Example.com ', 'a@b', 'a b@c.de', '@b.co', 'a@b.', `${'a'.repeat(250)}@b.co`]) {
      expect(emailProblem(value) === null, value).toBe(parseEmail(value).ok);
    }
    expect(emailProblem('  ')).toBe('Enter your email address.');
    expect(emailProblem('a@b')).toBe('Enter a valid email address.');
  });
});

describe('subscribeRequest', () => {
  it('builds the JSON body /subscribe reads', () => {
    const form = new FormData();
    form.append('email', '  launch@example.com ');
    form.append('frequency', 'weekly');
    form.append('launch_types', 'starship');
    form.append('launch_types', 'crewed');
    expect(subscribeRequest(form)).toEqual({
      email: 'launch@example.com',
      frequency: 'weekly',
      launch_types: ['starship', 'crewed'],
    });
  });

  it('sends all when no type is ticked', () => {
    const form = new FormData();
    form.append('email', 'launch@example.com');
    form.append('frequency', 'daily');
    expect(subscribeRequest(form).launch_types).toEqual(['all']);
  });
});

describe('failureText', () => {
  it('shows the server error when there is one', () => {
    expect(failureText(400, { error: 'Enter a valid email address.' })).toBe('Enter a valid email address.');
  });

  it('names the status when the body has no error', () => {
    expect(failureText(503, null)).toBe(
      'The server answered with HTTP 503 and did not save your choices. Try again in a few minutes.',
    );
    expect(failureText(500, { error: '  ' })).toContain('HTTP 500');
  });

  it('says when the request never reached the server', () => {
    expect(failureText(null, null)).toBe('Your request did not reach the server. Check your connection and try again.');
  });
});

describe('public/index.html signup form', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const values = (name: string) => [...html.matchAll(new RegExp(`name="${name}"[^>]*value="([^"]+)"`, 'g'))].map((m) => m[1]);

  it('posts to /subscribe with the field names the endpoint reads', () => {
    expect(html).toMatch(/<form[^>]*id="subscribe-form"[^>]*action="\/subscribe"[^>]*method="post"/);
    expect(html).toMatch(/<input[^>]*id="email"[^>]*name="email"/);
  });

  it('offers every frequency and launch type value, in order', () => {
    expect(values('frequency')).toEqual([...FREQUENCIES]);
    expect(values('launch_types')).toEqual([...LAUNCH_TYPES]);
  });
});
