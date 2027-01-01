import { describe, expect, it } from 'vitest';
import { addDays, startOfUtcDay, utcDayOf, type UtcDay } from '../daily-worker/src/days';
import { decideAlert, isImportantLaunch, type SubscriberHistory } from '../daily-worker/src/decide';
import { launchIdSchema, type Launch, type NetPrecision } from '../daily-worker/src/launch-library';
import { parsePreferences, type Category, type Frequency, type Preferences } from '../shared/preferences';

const DAY_MS = 24 * 60 * 60 * 1000;
const CRON = '00:30:00Z';
const START = '2027-03-01';

function day(offset: number): UtcDay {
  return addDays(utcDayOf(new Date(`${START}T00:00:00Z`)), offset);
}

function runAt(offset: number, time = CRON): Date {
  return new Date(`${day(offset)}T${time}`);
}

let nextId = 1;
function launch(
  name: string,
  liftoffDay: number,
  categories: readonly Category[],
  netPrecision: NetPrecision = 'time',
): Launch {
  const id = launchIdSchema.parse(`00000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`);
  return {
    id,
    name,
    rocket: 'Falcon 9 Block 5',
    pad: null,
    status: null,
    net: new Date(startOfUtcDay(day(0)).getTime() + liftoffDay * DAY_MS + 15 * 60 * 60 * 1000),
    netPrecision,
    categories: new Set(categories),
  };
}

function prefs(frequency: Frequency, launchTypes: readonly string[]): Preferences {
  const result = parsePreferences({ frequency, launchTypes });
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

const NONE_SENT: SubscriberHistory = { lastDigestDay: null, notifiedLaunchIds: new Set() };

interface SentEmail {
  readonly day: number;
  readonly kind: 'digest' | 'early';
  readonly launches: readonly string[];
}

/** Runs the daily cron for `days` days, recording each email as sent. */
function simulate(input: {
  preferences: Preferences;
  days: number;
  launchesOn: (dayOffset: number) => readonly Launch[];
  history?: SubscriberHistory;
}): SentEmail[] {
  let history = input.history ?? NONE_SENT;
  const sent: SentEmail[] = [];
  for (let offset = 0; offset < input.days; offset++) {
    const decision = decideAlert({
      now: runAt(offset),
      preferences: input.preferences,
      history,
      launches: input.launchesOn(offset),
    });
    if (decision.kind === 'none') continue;
    sent.push({ day: offset, kind: decision.kind, launches: decision.launches.map((l) => l.name) });
    history = {
      lastDigestDay: decision.kind === 'digest' ? day(offset) : history.lastDigestDay,
      notifiedLaunchIds: new Set([...history.notifiedLaunchIds, ...decision.launches.map((l) => l.id)]),
    };
  }
  return sent;
}

describe('weekly subscribers (regression: legacy code sent them daily email)', () => {
  it('get one email in a week with a Starship launch inside 10 days', () => {
    const starship = launch('Starship Flight 12', 5, ['starship']);
    const sent = simulate({
      preferences: prefs('weekly', ['starship', 'starlink']),
      days: 7,
      launchesOn: () => [starship],
    });
    expect(sent).toEqual([{ day: 0, kind: 'digest', launches: ['Starship Flight 12'] }]);
  });

  it('wait for the next digest when new Starship launches keep appearing 9 days out', () => {
    const flights = Array.from({ length: 14 }, (_, i) => launch(`Starship Flight ${20 + i}`, i + 9, ['starship']));
    const sent = simulate({
      preferences: prefs('weekly', ['starship']),
      history: { lastDigestDay: day(0), notifiedLaunchIds: new Set() },
      days: 14,
      launchesOn: (offset) => flights.slice(0, offset + 1),
    });
    expect(sent.map((email) => [email.day, email.kind])).toEqual([[7, 'digest']]);
  });

  it('get nothing the day after a digest that already listed the launch', () => {
    const starship = launch('Starship Flight 12', 5, ['starship']);
    const decision = decideAlert({
      now: runAt(1),
      preferences: prefs('weekly', ['starship']),
      history: { lastDigestDay: day(0), notifiedLaunchIds: new Set([starship.id]) },
      launches: [starship],
    });
    expect(decision.kind).toBe('none');
  });
});

describe('digest cadence per frequency', () => {
  const schedule = Array.from({ length: 30 }, (_, i) => launch(`Starlink ${i}`, i, ['starlink']));

  it.each([
    ['daily', 1, 8],
    ['every_3_days', 3, 10],
    ['weekly', 7, 14],
  ] as const)('%s: digests every %i days covering launches up to %i days ahead', (frequency, interval, window) => {
    const sent = simulate({
      preferences: prefs(frequency, ['starlink']),
      days: 21,
      launchesOn: () => schedule,
    });

    expect(sent.every((email) => email.kind === 'digest')).toBe(true);
    expect(sent.map((email) => email.day)).toEqual(
      Array.from({ length: Math.ceil(21 / interval) }, (_, i) => i * interval),
    );
    const firstDigest = sent[0]?.launches ?? [];
    expect(firstDigest).toEqual(schedule.slice(0, window).map((l) => l.name));
  });

  it('never repeats a launch across digests', () => {
    for (const frequency of ['daily', 'every_3_days', 'weekly'] as const) {
      const sent = simulate({
        preferences: prefs(frequency, ['starlink']),
        days: 21,
        launchesOn: () => schedule,
      });
      const told = sent.flatMap((email) => email.launches);
      expect(new Set(told).size).toBe(told.length);
    }
  });

  it('counts cadence in UTC days, so a run a few seconds earlier than yesterday still sends', () => {
    const decision = decideAlert({
      now: runAt(1, '00:30:01Z'),
      preferences: prefs('daily', ['all']),
      history: { lastDigestDay: day(0), notifiedLaunchIds: new Set() },
      launches: [launch('Starlink A', 3, ['starlink'])],
    });
    expect(decision.kind).toBe('digest');
  });

  it('keeps a due digest pending until there is something new, then restarts the cadence', () => {
    const late = launch('Late Starlink', 12, ['starlink']);
    const sent = simulate({
      preferences: prefs('weekly', ['starlink']),
      history: { lastDigestDay: day(-10), notifiedLaunchIds: new Set() },
      days: 12,
      launchesOn: (offset) => (offset >= 2 ? [late] : []),
    });
    expect(sent).toEqual([{ day: 2, kind: 'digest', launches: ['Late Starlink'] }]);
  });
});

describe('important_only', () => {
  const launches = [
    launch('Starlink 1', 2, ['starlink']),
    launch('Starship Flight 13', 3, ['starship']),
    launch('Starship Starlink', 4, ['starship', 'starlink']),
    launch('Crew-15', 5, ['crewed']),
    launch('USSF-99', 6, ['major']),
  ];

  it('gets a daily digest of important launches only', () => {
    const sent = simulate({ preferences: prefs('important_only', ['all']), days: 3, launchesOn: () => launches });
    expect(sent).toEqual([
      { day: 0, kind: 'digest', launches: ['Starship Flight 13', 'Starship Starlink', 'Crew-15'] },
    ]);
  });

  it('with starship and starlink chosen, gets Starship flights and no Falcon 9 Starlink', () => {
    const sent = simulate({
      preferences: prefs('important_only', ['starship', 'starlink']),
      days: 3,
      launchesOn: () => launches,
    });
    expect(sent).toEqual([
      { day: 0, kind: 'digest', launches: ['Starship Flight 13', 'Starship Starlink'] },
    ]);
  });

  it('cannot be combined with only starlink, which would never send', () => {
    expect(parsePreferences({ frequency: 'important_only', launchTypes: ['starlink'] }).ok).toBe(false);
  });
});

describe('early alerts', () => {
  it('sends a launch added after the digest that lifts off before the next digest', () => {
    const known = launch('Starlink A', 9, ['starlink']);
    const added = launch('Starship Flight 14', 5, ['starship']);
    const sent = simulate({
      preferences: prefs('weekly', ['starship', 'starlink']),
      days: 8,
      launchesOn: (offset) => (offset >= 2 ? [known, added] : [known]),
    });
    expect(sent).toEqual([
      { day: 0, kind: 'digest', launches: ['Starlink A'] },
      { day: 2, kind: 'early', launches: ['Starship Flight 14'] },
    ]);
  });

  it('applies to every chosen type, not only important ones', () => {
    const added = launch('Starlink B', 2, ['starlink']);
    const sent = simulate({
      preferences: prefs('every_3_days', ['starlink']),
      history: { lastDigestDay: day(0), notifiedLaunchIds: new Set() },
      days: 2,
      launchesOn: (offset) => (offset >= 1 ? [added] : []),
    });
    expect(sent).toEqual([{ day: 1, kind: 'early', launches: ['Starlink B'] }]);
  });

  it('sends a launch moved earlier from outside the digest window', () => {
    const original = launch('Transporter 20', 20, ['major']);
    const moved = { ...original, net: new Date(original.net.getTime() - 15 * DAY_MS) };
    const sent = simulate({
      preferences: prefs('weekly', ['major']),
      history: { lastDigestDay: day(0), notifiedLaunchIds: new Set() },
      days: 7,
      launchesOn: (offset) => (offset >= 3 ? [moved] : [original]),
    });
    expect(sent).toEqual([{ day: 3, kind: 'early', launches: ['Transporter 20'] }]);
  });

  it('sends a launch whose date firms up before the next digest', () => {
    const vague = launch('Axiom 5', 30, ['crewed'], 'unconfirmed');
    const firm = { ...vague, net: new Date(vague.net.getTime() - 26 * DAY_MS), netPrecision: 'day' as const };
    const sent = simulate({
      preferences: prefs('weekly', ['crewed']),
      history: { lastDigestDay: day(0), notifiedLaunchIds: new Set() },
      days: 7,
      launchesOn: (offset) => (offset >= 2 ? [firm] : [vague]),
    });
    expect(sent).toEqual([{ day: 2, kind: 'early', launches: ['Axiom 5'] }]);
  });

  it('leaves a launch after the next digest day to that digest', () => {
    const added = launch('Starlink C', 9, ['starlink']);
    const sent = simulate({
      preferences: prefs('weekly', ['starlink']),
      history: { lastDigestDay: day(0), notifiedLaunchIds: new Set() },
      days: 8,
      launchesOn: (offset) => (offset >= 2 ? [added] : []),
    });
    expect(sent).toEqual([{ day: 7, kind: 'digest', launches: ['Starlink C'] }]);
  });
});

describe('no matching launches', () => {
  it('sends nothing when no launch matches the chosen types', () => {
    const decision = decideAlert({
      now: runAt(0),
      preferences: prefs('daily', ['crewed']),
      history: NONE_SENT,
      launches: [launch('Starlink A', 2, ['starlink']), launch('Amazon Leo', 3, [])],
    });
    expect(decision).toEqual({ kind: 'none' });
  });

  it('sends nothing when there are no launches', () => {
    expect(decideAlert({ now: runAt(0), preferences: prefs('weekly', ['all']), history: NONE_SENT, launches: [] })).toEqual({
      kind: 'none',
    });
  });

  it('ignores launches that already lifted off and dates that are not confirmed', () => {
    const decision = decideAlert({
      now: runAt(0),
      preferences: prefs('daily', ['all']),
      history: NONE_SENT,
      launches: [launch('Yesterday', -1, []), launch('Sometime in March', 3, [], 'unconfirmed')],
    });
    expect(decision).toEqual({ kind: 'none' });
  });

  it('sends uncategorized launches to subscribers who chose all', () => {
    const decision = decideAlert({
      now: runAt(0),
      preferences: prefs('daily', ['all']),
      history: NONE_SENT,
      launches: [launch('Amazon Leo', 3, [])],
    });
    expect(decision.kind).toBe('digest');
  });
});

describe('repeat runs on the same day', () => {
  const launches = [launch('Starlink A', 1, ['starlink']), launch('Starship B', 2, ['starship'])];

  it.each(['daily', 'every_3_days', 'weekly', 'important_only'] as const)(
    '%s: a second run after the digest sends nothing',
    (frequency) => {
      const preferences = prefs(frequency, ['all']);
      const first = decideAlert({ now: runAt(0), preferences, history: NONE_SENT, launches });
      if (first.kind === 'none') throw new Error('expected a first email');
      const second = decideAlert({
        now: runAt(0, '15:00:00Z'),
        preferences,
        history: { lastDigestDay: day(0), notifiedLaunchIds: new Set(first.launches.map((l) => l.id)) },
        launches,
      });
      expect(second).toEqual({ kind: 'none' });
    },
  );
});

describe('no matching launch is missed', () => {
  const kinds: readonly Category[] = ['starship', 'starlink', 'crewed', 'artemis', 'major'];
  const frequencies: readonly Frequency[] = ['daily', 'every_3_days', 'weekly', 'important_only'];

  it.each(frequencies)('%s: every matching launch seen before liftoff is sent before liftoff', (frequency) => {
    const launches = Array.from({ length: 40 }, (_, i) => ({
      launch: launch(`L${i}`, (i * 7) % 29, [kinds[i % kinds.length] ?? 'major']),
      appearsOn: Math.max(0, ((i * 7) % 29) - (i % 9)),
    }));
    const preferences = prefs(frequency, ['all']);
    const sent = simulate({
      preferences,
      days: 30,
      launchesOn: (offset) => launches.filter((l) => l.appearsOn <= offset).map((l) => l.launch),
    });
    const toldOn = new Map(sent.flatMap((email) => email.launches.map((name) => [name, email.day])));

    for (const { launch: l, appearsOn } of launches) {
      const matches = frequency !== 'important_only' || isImportantLaunch(l.categories);
      const seenBeforeLiftoff = runAt(appearsOn) < l.net;
      if (!matches || !seenBeforeLiftoff) continue;
      const toldDay = toldOn.get(l.name);
      if (toldDay === undefined) throw new Error(`${l.name} was never sent`);
      expect(runAt(toldDay) < l.net, `${l.name} was sent after liftoff`).toBe(true);
    }
  });
});
