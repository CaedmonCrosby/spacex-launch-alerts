import { describe, expect, it } from 'vitest';
import {
  isUnsubscribeToken,
  launchTypesToStored,
  parseEmail,
  parsePreferences,
} from '../shared/preferences';

describe('parsePreferences', () => {
  it('accepts every frequency with a matching launch type', () => {
    for (const frequency of ['daily', 'every_3_days', 'weekly', 'important_only']) {
      const result = parsePreferences({ frequency, launchTypes: ['starship'] });
      expect(result.ok).toBe(true);
    }
  });

  it('dedupes and orders categories', () => {
    const result = parsePreferences({
      frequency: 'weekly',
      launchTypes: ['major', 'starship', 'major'],
    });
    expect(result).toEqual({
      ok: true,
      value: {
        frequency: 'weekly',
        launchTypes: { kind: 'some', categories: ['starship', 'major'] },
      },
    });
  });

  it('treats all as covering every category', () => {
    const result = parsePreferences({ frequency: 'daily', launchTypes: ['starlink', 'all'] });
    expect(result).toEqual({
      ok: true,
      value: { frequency: 'daily', launchTypes: { kind: 'all' } },
    });
  });

  it.each([
    ['unknown frequency', { frequency: 'hourly', launchTypes: ['all'] }],
    ['missing frequency', { frequency: undefined, launchTypes: ['all'] }],
    ['empty launch types', { frequency: 'daily', launchTypes: [] }],
    ['unknown launch type', { frequency: 'daily', launchTypes: ['starship', 'blue-origin'] }],
    ['launch types not an array', { frequency: 'daily', launchTypes: 'starship' }],
  ])('rejects %s', (_label, input) => {
    expect(parsePreferences(input).ok).toBe(false);
  });

  it('rejects important_only when no chosen type can be important', () => {
    const result = parsePreferences({
      frequency: 'important_only',
      launchTypes: ['starlink', 'major'],
    });
    expect(result.ok).toBe(false);
  });

  it('accepts important_only with all or with one important type', () => {
    expect(parsePreferences({ frequency: 'important_only', launchTypes: ['all'] }).ok).toBe(true);
    expect(
      parsePreferences({ frequency: 'important_only', launchTypes: ['starlink', 'crewed'] }).ok,
    ).toBe(true);
  });

  it('round-trips to the stored array form', () => {
    const result = parsePreferences({ frequency: 'daily', launchTypes: ['crewed', 'starship'] });
    if (!result.ok) throw new Error(result.error);
    expect(launchTypesToStored(result.value.launchTypes)).toEqual(['starship', 'crewed']);
  });
});

describe('parseEmail', () => {
  it('trims and lowercases', () => {
    expect(parseEmail('  Sam.Smith@Example.COM ')).toEqual({ ok: true, value: 'sam.smith@example.com' });
  });

  it.each([undefined, 42, '', 'no-at-sign', 'a@b', 'a b@example.com', `${'a'.repeat(250)}@x.io`])(
    'rejects %j',
    (input) => {
      expect(parseEmail(input).ok).toBe(false);
    },
  );
});

describe('isUnsubscribeToken', () => {
  it('accepts 43 base64url characters only', () => {
    expect(isUnsubscribeToken('A'.repeat(43))).toBe(true);
    expect(isUnsubscribeToken('aB3_-'.repeat(8) + 'xyz')).toBe(true);
    expect(isUnsubscribeToken('A'.repeat(42))).toBe(false);
    expect(isUnsubscribeToken(`${'A'.repeat(42)}=`)).toBe(false);
    expect(isUnsubscribeToken(`${'A'.repeat(40)}&a=`)).toBe(false);
  });
});
