import { z } from 'zod';
import { err, ok, type Result } from './result';

export const FREQUENCIES = ['daily', 'every_3_days', 'weekly', 'important_only'] as const;
export type Frequency = (typeof FREQUENCIES)[number];

export const CATEGORIES = ['starship', 'starlink', 'crewed', 'artemis', 'major'] as const;
export type Category = (typeof CATEGORIES)[number];

export const LAUNCH_TYPES = [...CATEGORIES, 'all'] as const;
export type LaunchType = (typeof LAUNCH_TYPES)[number];

export const IMPORTANT_CATEGORIES = [
  'starship',
  'crewed',
  'artemis',
] as const satisfies readonly Category[];

export type LaunchTypeSelection =
  | { readonly kind: 'all' }
  | { readonly kind: 'some'; readonly categories: readonly [Category, ...Category[]] };

export interface Preferences {
  readonly frequency: Frequency;
  readonly launchTypes: LaunchTypeSelection;
}

export type EmailAddress = string & { readonly __brand: 'EmailAddress' };
export type UnsubscribeToken = string & { readonly __brand: 'UnsubscribeToken' };

const frequencySchema = z.enum(FREQUENCIES);
const launchTypesSchema = z.array(z.enum(LAUNCH_TYPES)).min(1);

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 254;
export const UNSUBSCRIBE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function parseEmail(input: unknown): Result<EmailAddress> {
  if (typeof input !== 'string') return err('Enter your email address.');
  const email = input.trim().toLowerCase();
  if (email.length > MAX_EMAIL_LENGTH || !isEmailAddress(email)) {
    return err('Enter a valid email address.');
  }
  return ok(email);
}

function isEmailAddress(value: string): value is EmailAddress {
  return EMAIL_PATTERN.test(value);
}

export function isUnsubscribeToken(value: string): value is UnsubscribeToken {
  return UNSUBSCRIBE_TOKEN_PATTERN.test(value);
}

export function parsePreferences(input: {
  readonly frequency: unknown;
  readonly launchTypes: unknown;
}): Result<Preferences> {
  const frequency = frequencySchema.safeParse(input.frequency);
  if (!frequency.success) return err('Choose how often you want email.');

  const types = launchTypesSchema.safeParse(input.launchTypes);
  if (!types.success) return err('Choose at least one launch type.');

  const launchTypes = selectionFrom(types.data);
  if (frequency.data === 'important_only' && !canMatchImportant(launchTypes)) {
    return err(
      'Only important launches covers Starship, crewed and Artemis launches. Choose at least one of those types, or choose All.',
    );
  }
  return ok({ frequency: frequency.data, launchTypes });
}

function selectionFrom(types: readonly LaunchType[]): LaunchTypeSelection {
  const chosen = new Set(types);
  const [first, ...rest] = CATEGORIES.filter((category) => chosen.has(category));
  if (chosen.has('all') || first === undefined) return { kind: 'all' };
  return { kind: 'some', categories: [first, ...rest] };
}

function canMatchImportant(selection: LaunchTypeSelection): boolean {
  switch (selection.kind) {
    case 'all':
      return true;
    case 'some':
      return selection.categories.some(isImportantCategory);
  }
}

export function isImportantCategory(category: Category): boolean {
  return (IMPORTANT_CATEGORIES as readonly Category[]).includes(category);
}

export function launchTypesToStored(selection: LaunchTypeSelection): readonly LaunchType[] {
  switch (selection.kind) {
    case 'all':
      return ['all'];
    case 'some':
      return selection.categories;
  }
}
