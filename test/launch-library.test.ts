import { describe, expect, it, vi } from 'vitest';
import {
  fetchSpaceXLaunches,
  LAUNCH_LIBRARY_URL,
  parseLaunchPage,
} from '../daily-worker/src/launch-library';
import upcoming from './fixtures/ll2-upcoming-spacex.json';

const [starlink, ussf] = upcoming.results;

function page(results: unknown[], next: string | null = null): unknown {
  return { count: results.length, next, previous: null, results };
}

describe('parseLaunchPage', () => {
  it('maps Launch Library fields to display data', () => {
    const [launch] = parseLaunchPage(page([starlink])).launches;
    expect(launch).toMatchObject({
      id: '3cdb9dee-b5cb-406c-bbd1-06a219930fb7',
      name: 'Starlink Group 15-21',
      rocket: 'Falcon 9 Block 5',
      pad: 'Space Launch Complex 4E, Vandenberg SFB, CA, USA',
      status: 'Launch Successful',
      net: new Date('2026-12-26T22:28:02Z'),
      netPrecision: 'time',
    });
  });

  it('marks month, quarter and year dates as unconfirmed and day dates as day', () => {
    const byName = new Map(
      parseLaunchPage(upcoming).launches.map((launch) => [launch.name, launch.netPrecision]),
    );
    expect(byName.get('Axiom Space Mission 5')).toBe('unconfirmed');
    expect(byName.get('Haven-1')).toBe('unconfirmed');
    expect(byName.get('NROL-86')).toBe('unconfirmed');
    expect(byName.get('Vast-PAM-1 (Vast ISS Mission 1)')).toBe('day');
  });

  it('drops the placeholder pad name and keeps the location', () => {
    const haven = parseLaunchPage(upcoming).launches.find((launch) => launch.name === 'Haven-1');
    expect(haven?.pad).toBe('Cape Canaveral SFS, FL, USA');
  });

  it('skips malformed and non-SpaceX launches without dropping the rest', () => {
    const result = parseLaunchPage(
      page([
        { ...starlink, net: 'soon' },
        { ...ussf, launch_service_provider: { name: 'Rocket Lab' } },
        { name: 'no id' },
        ussf,
      ]),
    );
    expect(result.launches.map((launch) => launch.name)).toEqual(['USSF-494']);
    expect(result.skipped.map((skip) => skip.id)).toEqual([starlink?.id, ussf?.id, null]);
  });

  it('rejects a response that is not a launch page', () => {
    expect(() => parseLaunchPage({ detail: 'Request was throttled.' })).toThrow();
  });
});

describe('fetchSpaceXLaunches', () => {
  it('asks for SpaceX launches up to the lookahead end and follows pages', async () => {
    const second = `${LAUNCH_LIBRARY_URL}/launches/upcoming/?offset=100`;
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json(page([starlink], second)))
      .mockResolvedValueOnce(Response.json(page([ussf])));

    const result = await fetchSpaceXLaunches({ fetch, until: new Date('2027-01-07T00:00:00Z') });

    expect(result.launches).toHaveLength(2);
    const firstUrl = new URL(String(fetch.mock.calls[0]?.[0]));
    expect(firstUrl.origin + firstUrl.pathname).toBe(`${LAUNCH_LIBRARY_URL}/launches/upcoming/`);
    expect(firstUrl.searchParams.get('lsp__name')).toBe('SpaceX');
    expect(firstUrl.searchParams.get('mode')).toBe('detailed');
    expect(firstUrl.searchParams.get('net__lte')).toBe('2027-01-07T00:00:00.000Z');
    expect(fetch.mock.calls[1]?.[0]).toBe(second);
  });

  it('fails on an HTTP error so the run does not treat it as no launches', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('throttled', { status: 429 }));
    await expect(fetchSpaceXLaunches({ fetch, until: new Date() })).rejects.toThrow('429');
  });

  it('refuses to follow a next link to another host', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json(page([], 'https://evil.example/x')));
    await expect(fetchSpaceXLaunches({ fetch, until: new Date() })).rejects.toThrow(
      'Unexpected next page URL',
    );
  });
});
