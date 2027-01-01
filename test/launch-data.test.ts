import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseLaunchPage } from '../daily-worker/src/launch-library';
import {
  LAUNCHES_URL,
  countdown,
  formatLiftoff,
  loadLaunches,
  matchesFilter,
  nextLaunch,
  parseLaunchList,
  precisionFrom,
  type LaunchList,
  type PageLaunch,
} from '../site/launch-data';

const recorded: unknown = JSON.parse(
  readFileSync(new URL('./fixtures/ll2-upcoming-spacex.json', import.meta.url), 'utf8'),
);

function parsed(): LaunchList {
  const list = parseLaunchList(recorded);
  if (list === null) throw new Error('fixture did not parse');
  return list;
}

function byName(name: string): PageLaunch {
  const launch = parsed().launches.find((candidate) => candidate.name === name);
  if (launch === undefined) throw new Error(`${name} missing`);
  return launch;
}

describe('parseLaunchList on recorded Launch Library 2.3.0 data', () => {
  it('keeps every SpaceX launch in liftoff order', () => {
    const { launches, total } = parsed();
    expect(launches).toHaveLength(19);
    expect(total).toBe(19);
    const times = launches.map((launch) => launch.net.getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(launches[0]?.name).toBe('Starlink Group 15-21');
  });

  it('reads rocket, pad, status and types', () => {
    const starlink = byName('Starlink Group 15-21');
    expect(starlink.rocket).toBe('Falcon 9 Block 5');
    expect(starlink.pad).toBe('Space Launch Complex 4E, Vandenberg SFB, CA, USA');
    expect(starlink.status).toBe('Launch Successful');
    expect(starlink.tone).toBe('go');
    expect([...starlink.categories]).toEqual(['starlink']);
    expect(byName('NROL-195').tone).toBe('pending');
    expect(byName('Griffin Mission One').categories.has('major')).toBe(true);
  });

  it('assigns the same types as the cron, so the filter matches the emails', () => {
    const worker = new Map(parseLaunchPage(recorded).launches.map((launch) => [launch.id as string, [...launch.categories].sort()]));
    const { launches } = parsed();
    expect(worker.size).toBe(launches.length);
    for (const launch of launches) expect([...launch.categories].sort(), launch.name).toEqual(worker.get(launch.id));
    expect(byName('Crew-14').categories.has('crewed')).toBe(true);
    expect(byName('Haven-1').categories.has('crewed')).toBe(false);
  });

  it('returns null for anything that is not a launch list', () => {
    expect(parseLaunchList(null)).toBeNull();
    expect(parseLaunchList({ detail: 'Request was throttled.' })).toBeNull();
    expect(parseLaunchList({ count: 0, results: [] })).toEqual({ launches: [], total: 0 });
  });

  it('drops launches from other providers', () => {
    const other = { id: 'x', name: 'Other', net: '2027-01-01T00:00:00Z', launch_service_provider: { name: 'Rocket Lab' } };
    expect(parseLaunchList({ count: 1, results: [other] })?.launches).toEqual([]);
  });
});

describe('formatLiftoff', () => {
  const at = (net: string, abbrev: string | null) => formatLiftoff({ net: new Date(net), precision: precisionFrom(abbrev) });

  it('shows the time only when it is known', () => {
    expect(at('2026-12-26T19:18:00Z', 'MIN')).toEqual({ date: 'Sat, Dec 26', detail: '19:18 UTC' });
    expect(at('2027-07-13T00:00:00Z', 'DAY')).toEqual({ date: 'Tue, Jul 13', detail: 'Time not set' });
  });

  it('shows only the period when the day is not known', () => {
    expect(at('2027-01-31T00:00:00Z', 'M')).toEqual({ date: 'Jan 2027', detail: 'Day not set' });
    expect(at('2027-03-31T00:00:00Z', 'Q1')).toEqual({ date: 'Q1 2027', detail: 'Day not set' });
    expect(at('2027-06-30T00:00:00Z', 'H1')).toEqual({ date: 'H1 2027', detail: 'Day not set' });
    expect(at('2027-06-30T00:00:00Z', 'FY')).toEqual({ date: 'FY 2027', detail: 'Day not set' });
    expect(at('2027-12-31T00:00:00Z', 'Y')).toEqual({ date: '2027', detail: 'Day not set' });
    expect(at('2027-01-04T00:00:00Z', 'W').date).toBe('Week of Jan 4');
  });
});

describe('countdown', () => {
  const now = new Date('2026-12-24T16:00:00Z');

  it('counts down to a known time', () => {
    const left = countdown({ net: new Date('2026-12-26T19:18:00Z'), precision: { kind: 'time' } }, now);
    expect(left).toEqual({ visible: 'T−2d 03h 18m', spoken: '2 days, 3 hours, 18 minutes to liftoff' });
  });

  it('counts days to a known day and stops at today', () => {
    expect(countdown({ net: new Date('2026-12-27T00:00:00Z'), precision: { kind: 'day' } }, now)?.visible).toBe('In 3 days');
    expect(countdown({ net: new Date('2026-12-24T00:00:00Z'), precision: { kind: 'day' } }, now)?.visible).toBe('Today');
  });

  it('says nothing when the day is not known', () => {
    expect(countdown({ net: new Date('2027-01-31T00:00:00Z'), precision: { kind: 'month' } }, now)).toBeNull();
  });
});

describe('nextLaunch and matchesFilter', () => {
  it('picks the first launch still to come with a known day', () => {
    const { launches } = parsed();
    expect(nextLaunch(launches, new Date('2026-12-24T16:00:00Z'))?.name).toBe('Starlink Group 15-21');
    expect(nextLaunch(launches, new Date('2026-12-27T00:00:00Z'))?.name).toBe('Amazon Leo (LF-05)');
  });

  it('filters by type and searches name, rocket and pad', () => {
    const starlink = byName('Starlink Group 15-21');
    expect(matchesFilter(starlink, 'all', '')).toBe(true);
    expect(matchesFilter(starlink, 'starlink', '')).toBe(true);
    expect(matchesFilter(starlink, 'major', '')).toBe(false);
    expect(matchesFilter(starlink, 'all', 'vandenberg')).toBe(true);
    expect(matchesFilter(starlink, 'all', 'falcon 9')).toBe(true);
    expect(matchesFilter(starlink, 'all', 'starship')).toBe(false);
  });
});

describe('loadLaunches', () => {
  const answer = (response: Response) => () => Promise.resolve(response);

  it('asks for SpaceX launches in detailed mode, which lists spacecraft', async () => {
    const urls: string[] = [];
    await loadLaunches((url) => {
      urls.push(url);
      return Promise.resolve(Response.json(recorded));
    });
    expect(new URL(urls[0] ?? '').searchParams.get('lsp__name')).toBe('SpaceX');
    expect(new URL(urls[0] ?? '').searchParams.get('mode')).toBe('detailed');
    expect(urls).toEqual([LAUNCHES_URL]);
  });

  it('returns the list on success', async () => {
    const result = await loadLaunches(answer(Response.json(recorded)));
    expect(result.ok && result.list.launches.length).toBe(19);
  });

  it('names each failure', async () => {
    expect(await loadLaunches(answer(new Response('{}', { status: 429 })))).toEqual({ ok: false, failure: { kind: 'rate_limited' } });
    expect(await loadLaunches(answer(new Response('oops', { status: 502 })))).toEqual({
      ok: false,
      failure: { kind: 'http', status: 502 },
    });
    expect(await loadLaunches(() => Promise.reject(new TypeError('offline')))).toEqual({ ok: false, failure: { kind: 'network' } });
    expect(await loadLaunches(answer(new Response('<html>')))).toEqual({ ok: false, failure: { kind: 'unreadable' } });
    expect(await loadLaunches(answer(Response.json({ detail: 'x' })))).toEqual({ ok: false, failure: { kind: 'unreadable' } });
  });
});
