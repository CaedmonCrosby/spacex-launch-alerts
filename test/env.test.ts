import { describe, expect, it } from 'vitest';
import { DEFAULT_MAX_SUBREQUESTS, parseWorkerEnv } from '../daily-worker/src/env';

const complete = {
  SUPABASE_URL: 'https://project.supabase.co/',
  SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_value',
  RESEND_API_KEY: 're_value',
  FROM_EMAIL: 'Alerts <alerts@example.com>',
  BASE_URL: 'https://alerts.example/',
  POSTAL_ADDRESS: '1 Example St\nSpringfield, ST 00000',
};

describe('parseWorkerEnv', () => {
  it('accepts a complete environment and trims trailing slashes', () => {
    const result = parseWorkerEnv(complete);
    expect(result).toEqual({
      ok: true,
      value: {
        ...complete,
        SUPABASE_URL: 'https://project.supabase.co',
        BASE_URL: 'https://alerts.example',
        MAX_SUBREQUESTS: DEFAULT_MAX_SUBREQUESTS,
      },
    });
  });

  it.each(['', '   '])('refuses to run without a postal address (%j)', (address) => {
    expect(parseWorkerEnv({ ...complete, POSTAL_ADDRESS: address })).toEqual({
      ok: false,
      error: 'missing or invalid: POSTAL_ADDRESS',
    });
    const withoutAddress: Record<string, unknown> = { ...complete };
    delete withoutAddress.POSTAL_ADDRESS;
    expect(parseWorkerEnv(withoutAddress)).toMatchObject({ ok: false });
  });

  it('names every bad variable and never echoes a value', () => {
    const result = parseWorkerEnv({ ...complete, RESEND_API_KEY: '', BASE_URL: 'not a url', SUPABASE_URL: undefined });
    expect(result).toEqual({
      ok: false,
      error: 'missing or invalid: SUPABASE_URL, RESEND_API_KEY, BASE_URL',
    });
    const leaky = parseWorkerEnv({ ...complete, SUPABASE_SERVICE_ROLE_KEY: 42 });
    expect(JSON.stringify(leaky)).not.toContain('42');
  });

  it('reads MAX_SUBREQUESTS as a number', () => {
    expect(parseWorkerEnv({ ...complete, MAX_SUBREQUESTS: '1000' })).toMatchObject({
      ok: true,
      value: { MAX_SUBREQUESTS: 1000 },
    });
  });
});
