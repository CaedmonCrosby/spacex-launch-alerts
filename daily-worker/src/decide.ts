import {
  FREQUENCIES,
  isImportantCategory,
  type Category,
  type Frequency,
  type Preferences,
} from '../../shared/preferences';
import { addDays, startOfUtcDay, utcDayOf, type UtcDay } from './days';
import type { AlertKind } from './email';
import type { Launch, LaunchId } from './launch-library';

/** Days between digests. important_only gets a daily digest of important launches. */
export const DIGEST_INTERVAL_DAYS: Readonly<Record<Frequency, number>> = {
  daily: 1,
  every_3_days: 3,
  weekly: 7,
  important_only: 1,
};

/** A digest covers launches this many days past the day the next digest is due. */
export const NOTICE_DAYS = 7;

export interface SubscriberHistory {
  /** UTC day of the latest digest that was claimed, sent or possibly sent. */
  readonly lastDigestDay: UtcDay | null;
  readonly notifiedLaunchIds: ReadonlySet<LaunchId>;
}

export type AlertDecision =
  | { readonly kind: 'none' }
  | { readonly kind: AlertKind; readonly launches: readonly [Launch, ...Launch[]] };

export function decideAlert(input: {
  readonly now: Date;
  readonly preferences: Preferences;
  readonly history: SubscriberHistory;
  readonly launches: readonly Launch[];
}): AlertDecision {
  const { now, preferences, history } = input;
  const today = utcDayOf(now);
  const interval = DIGEST_INTERVAL_DAYS[preferences.frequency];
  const lastDigestDay = history.lastDigestDay;

  const unseen = input.launches
    .filter(
      (launch) =>
        launch.net > now &&
        launch.netPrecision !== 'unconfirmed' &&
        !history.notifiedLaunchIds.has(launch.id) &&
        matchesPreferences(preferences, launch.categories),
    )
    .sort((a, b) => a.net.getTime() - b.net.getTime());

  if (lastDigestDay === null || today >= addDays(lastDigestDay, interval)) {
    const windowEnd = startOfUtcDay(addDays(today, interval + NOTICE_DAYS));
    return decision('digest', unseen.filter((launch) => launch.net < windowEnd));
  }

  const nextDigestDay = addDays(lastDigestDay, interval);
  const tellBy = startOfUtcDay(addDays(nextDigestDay, 1));
  return decision('early', unseen.filter((launch) => launch.net < tellBy));
}

function decision(kind: AlertKind, launches: readonly Launch[]): AlertDecision {
  const [first, ...rest] = launches;
  return first === undefined ? { kind: 'none' } : { kind, launches: [first, ...rest] };
}

export function matchesPreferences(
  preferences: Preferences,
  categories: ReadonlySet<Category>,
): boolean {
  const selection = preferences.launchTypes;
  const chosen = (category: Category): boolean =>
    categories.has(category) &&
    (selection.kind === 'all' || selection.categories.includes(category));

  if (preferences.frequency === 'important_only') {
    return [...categories].some((category) => isImportantCategory(category) && chosen(category));
  }
  return selection.kind === 'all' || selection.categories.some((category) => chosen(category));
}

export function isImportantLaunch(categories: ReadonlySet<Category>): boolean {
  return [...categories].some(isImportantCategory);
}

/** Latest liftoff time any subscriber's decision can look at on this day. */
export function lookaheadEnd(today: UtcDay): Date {
  const longest = Math.max(...FREQUENCIES.map((frequency) => DIGEST_INTERVAL_DAYS[frequency]));
  return startOfUtcDay(addDays(today, longest + NOTICE_DAYS));
}
