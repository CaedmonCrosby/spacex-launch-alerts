import type { Category } from '../../shared/preferences';

export interface SpacecraftFlight {
  readonly crewListed: boolean;
  readonly humanRated: boolean | null;
}

export interface ClassifierInput {
  readonly name: string;
  readonly missionName: string | null;
  readonly missionType: string | null;
  readonly rocketName: string;
  readonly programNames: readonly string[];
  /** `null` when Launch Library sent no spacecraft data for the launch. */
  readonly spacecraft: readonly SpacecraftFlight[] | null;
}

const CREWED_MISSION_TYPES = new Set(['Human Exploration', 'Tourism']);
const CREWED_PROGRAMS = new Set(['Commercial Crew Program', 'Axiom Private Spaceflight', 'Polaris']);
const CARGO_PROGRAMS = new Set(['Commercial Resupply Services']);

/**
 * Launch Library 2 structured fields decide each category. Names are read only
 * for tokens that have no structured field: Starlink missions without the
 * program, Starship HLS flights that have no Artemis program yet, and GPS.
 */
export function classifyLaunch(launch: ClassifierInput): ReadonlySet<Category> {
  const programs = new Set(launch.programNames);
  const names = `${launch.name} ${launch.missionName ?? ''}`;
  const categories = new Set<Category>();

  if (launch.rocketName === 'Starship' || programs.has('SpaceX Starship')) {
    categories.add('starship');
  }
  if (programs.has('Starlink') || /\bStarlink\b/i.test(names)) {
    categories.add('starlink');
  }
  if (isCrewed(launch, programs)) {
    categories.add('crewed');
  }
  if (programs.has('Artemis') || /\b(Artemis|HLS)\b/i.test(names)) {
    categories.add('artemis');
  }
  if (
    launch.rocketName === 'Falcon Heavy' ||
    launch.missionType === 'Government/Top Secret' ||
    launch.missionType === 'Resupply' ||
    [...programs].some((program) => CARGO_PROGRAMS.has(program)) ||
    programs.has('Global Positioning System') ||
    /\bGPS\b/.test(names)
  ) {
    categories.add('major');
  }
  return categories;
}

/**
 * People can only fly on a spacecraft, so a launch with none is uncrewed. A
 * human-rated spacecraft counts as crewed before its crew is listed, and so
 * does one whose rating is unknown. Without spacecraft data, the mission type
 * and program decide.
 */
function isCrewed(launch: ClassifierInput, programs: ReadonlySet<string>): boolean {
  if (launch.spacecraft === null) {
    return (
      (launch.missionType !== null && CREWED_MISSION_TYPES.has(launch.missionType)) ||
      [...programs].some((program) => CREWED_PROGRAMS.has(program))
    );
  }
  return launch.spacecraft.some((flight) => flight.crewListed || flight.humanRated !== false);
}
