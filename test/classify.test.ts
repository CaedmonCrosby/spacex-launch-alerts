import { describe, expect, it } from 'vitest';
import { parseLaunchPage } from '../daily-worker/src/launch-library';
import previous from './fixtures/ll2-previous-crewed.json';
import upcoming from './fixtures/ll2-upcoming-spacex.json';

function categoriesByName(json: unknown): Record<string, string[]> {
  const page = parseLaunchPage(json);
  expect(page.skipped).toEqual([]);
  return Object.fromEntries(page.launches.map((launch) => [launch.name, [...launch.categories].sort()]));
}

function upcomingLaunch(missionName: string): (typeof upcoming.results)[number] {
  const found = upcoming.results.find((launch) => launch.mission.name === missionName);
  if (found === undefined) throw new Error(`fixture has no ${missionName}`);
  return found;
}

describe('classifyLaunch on recorded Launch Library 2.3.0 data', () => {
  it('classifies upcoming SpaceX launches from structured fields', () => {
    expect(categoriesByName(upcoming)).toEqual({
      'Starlink Group 15-21': ['starlink'],
      'USSF-494': ['major'],
      'NROL-195': ['major'],
      'Amazon Leo (LF-05)': [],
      'Axiom Space Mission 5': ['crewed'],
      'SDA Tranche 2 Transport Layer C': ['major'],
      'Griffin Mission One': ['major'],
      'Starlink Group 30-1 (Starship Flight 17)': ['starlink', 'starship'],
      'Crew-14': ['crewed'],
      'Crew-15': ['crewed'],
      'Haven-1': [],
      'SpaceX HLS LEO Demo': ['artemis', 'starship'],
      'Dragon CRS-2 SpX-36': ['major'],
      'Cygnus CRS-2 NG-22': ['major'],
      'Vast-PAM-1 (Vast ISS Mission 1)': ['crewed'],
      'Haven-1 Crew-1': ['crewed'],
      'Transporter 19 (Dedicated SSO Rideshare)': [],
      'NROL-86': ['major'],
      'COMSATBw 3 Sparrow': ['major'],
    });
  });

  it('does not count a cargo Dragon as crewed', () => {
    expect(categoriesByName(upcoming)['Dragon CRS-2 SpX-36']).not.toContain('crewed');
  });

  it('does not count uncrewed flights of hardware built for crews as crewed', () => {
    const categories = categoriesByName(upcoming);
    expect(categories['Haven-1']).not.toContain('crewed');
    expect(categories['SpaceX HLS LEO Demo']).not.toContain('crewed');
  });

  it('counts a human-rated spacecraft as crewed before its crew is listed', () => {
    const crew15 = upcomingLaunch('Crew-15');
    expect(crew15.rocket.spacecraft_stage[0]?.launch_crew).toEqual([]);
    expect(categoriesByName(upcoming)['Crew-15']).toEqual(['crewed']);
  });

  it('falls back to mission type when Launch Library sends no spacecraft data', () => {
    const haven = upcomingLaunch('Haven-1');
    const withoutSpacecraft = { ...haven, rocket: { configuration: haven.rocket.configuration } };
    const page = parseLaunchPage({ next: null, results: [withoutSpacecraft] });
    expect([...(page.launches[0]?.categories ?? [])]).toEqual(['crewed']);
  });

  it('counts private crewed flights whose names say nothing about crew', () => {
    expect(categoriesByName(previous)).toEqual({
      Fram2: ['crewed'],
      'Polaris Dawn': ['crewed'],
      Inspiration4: ['crewed'],
      'Crew-11': ['crewed'],
      'Axiom Space Mission 4': ['crewed'],
      'SpX-DM2 (Demonstration Mission 2)': ['crewed'],
    });
  });
});
