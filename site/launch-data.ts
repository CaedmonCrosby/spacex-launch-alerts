import { classifyLaunch, type SpacecraftFlight } from '../daily-worker/src/classify';
import type { Category } from '../shared/preferences';

/** `detailed` mode, as the cron uses, because only it lists the spacecraft that decide the crewed type. */
export const LAUNCHES_URL =
  'https://ll.thespacedevs.com/2.3.0/launches/upcoming/?format=json&mode=detailed&limit=50&lsp__name=SpaceX';

/**
 * How exactly Launch Library 2 knows the liftoff. For `month` and coarser it sets
 * `net` to the end of the period, so only the period itself is meaningful.
 */
export type Precision =
  | { readonly kind: 'time' }
  | { readonly kind: 'day' }
  | { readonly kind: 'week' }
  | { readonly kind: 'month' }
  | { readonly kind: 'period'; readonly label: string };

export type StatusTone = 'go' | 'hold' | 'pending';

export interface PageLaunch {
  readonly id: string;
  readonly name: string;
  readonly rocket: string | null;
  readonly pad: string | null;
  readonly status: string | null;
  readonly tone: StatusTone;
  readonly net: Date;
  readonly precision: Precision;
  readonly categories: ReadonlySet<Category>;
}

export interface LaunchList {
  readonly launches: readonly PageLaunch[];
  /** Upcoming SpaceX launches Launch Library knows about, which can exceed the page size. */
  readonly total: number;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const PERIODS: Readonly<Record<string, string>> = {
  Q1: 'Q1',
  Q2: 'Q2',
  Q3: 'Q3',
  Q4: 'Q4',
  H1: 'H1',
  H2: 'H2',
  FY: 'FY',
  Y: '',
};

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function field(value: unknown, ...path: readonly string[]): unknown {
  let current = value;
  for (const key of path) {
    if (!isObject(current)) return undefined;
    current = current[key];
  }
  return current;
}

export function precisionFrom(abbrev: string | null): Precision {
  if (abbrev === null || abbrev === 'SEC' || abbrev === 'MIN' || abbrev === 'HR') return { kind: 'time' };
  if (abbrev === 'W' || abbrev === 'WK') return { kind: 'week' };
  if (abbrev === 'M') return { kind: 'month' };
  const period = PERIODS[abbrev];
  return period === undefined ? { kind: 'day' } : { kind: 'period', label: period };
}

export function toneFrom(abbrev: string | null): StatusTone {
  if (abbrev === null) return 'pending';
  switch (abbrev) {
    case 'Go':
    case 'Success':
    case 'In Flight':
      return 'go';
    case 'Hold':
    case 'Failure':
    case 'Partial Failure':
      return 'hold';
    default:
      return 'pending';
  }
}

function padLabel(raw: unknown): string | null {
  const name = text(field(raw, 'pad', 'name'));
  const location = text(field(raw, 'pad', 'location', 'name'));
  const parts = [name === 'Unknown Pad' ? null : name, location].filter((part) => part !== null);
  return parts.length === 0 ? null : parts.join(', ');
}

/** Read the way daily-worker/src/launch-library.ts reads it, so the page and the emails agree on crewed. */
function spacecraftFlights(raw: unknown): SpacecraftFlight[] | null {
  const stages = field(raw, 'rocket', 'spacecraft_stage');
  if (!Array.isArray(stages)) return null;
  return stages.map((stage) => {
    const crew = field(stage, 'launch_crew');
    const humanRated = field(stage, 'spacecraft', 'spacecraft_config', 'human_rated');
    return {
      crewListed: Array.isArray(crew) && crew.length > 0,
      humanRated: typeof humanRated === 'boolean' ? humanRated : null,
    };
  });
}

function parseLaunch(raw: unknown): PageLaunch | null {
  if (!isObject(raw)) return null;
  const id = text(raw.id);
  const name = text(field(raw, 'mission', 'name')) ?? text(raw.name);
  const netText = text(raw.net);
  const net = netText === null ? null : new Date(netText);
  if (id === null || name === null || net === null || Number.isNaN(net.getTime())) return null;
  if (text(field(raw, 'launch_service_provider', 'name')) !== 'SpaceX') return null;

  const rocketName = text(field(raw, 'rocket', 'configuration', 'name'));
  const programs = Array.isArray(raw.program) ? raw.program : [];
  const statusAbbrev = text(field(raw, 'status', 'abbrev'));
  return {
    id,
    name,
    rocket: text(field(raw, 'rocket', 'configuration', 'full_name')) ?? rocketName,
    pad: padLabel(raw),
    status: text(field(raw, 'status', 'name')),
    tone: toneFrom(statusAbbrev),
    net,
    precision: precisionFrom(text(field(raw, 'net_precision', 'abbrev'))),
    categories: classifyLaunch({
      name: text(raw.name) ?? name,
      missionName: text(field(raw, 'mission', 'name')),
      missionType: text(field(raw, 'mission', 'type')),
      rocketName: rocketName ?? '',
      programNames: programs.map((program) => text(field(program, 'name'))).filter((p) => p !== null),
      spacecraft: spacecraftFlights(raw),
    }),
  };
}

/** Returns null when the response is not a Launch Library launch list. */
export function parseLaunchList(json: unknown): LaunchList | null {
  if (!isObject(json) || !Array.isArray(json.results)) return null;
  const launches = json.results
    .map(parseLaunch)
    .filter((launch) => launch !== null)
    .sort((a, b) => a.net.getTime() - b.net.getTime());
  const total = typeof json.count === 'number' ? Math.max(json.count, launches.length) : launches.length;
  return { launches, total };
}

export function formatDay(date: Date): string {
  return `${WEEKDAYS[date.getUTCDay()] ?? ''}, ${MONTHS[date.getUTCMonth()] ?? ''} ${date.getUTCDate()}`;
}

export function formatClock(date: Date): string {
  const hours = String(date.getUTCHours()).padStart(2, '0');
  const minutes = String(date.getUTCMinutes()).padStart(2, '0');
  return `${hours}:${minutes} UTC`;
}

/** The liftoff as two lines: the date as precisely as it is known, then the time or what is missing. */
export function formatLiftoff(launch: Pick<PageLaunch, 'net' | 'precision'>): {
  readonly date: string;
  readonly detail: string;
} {
  const { net, precision } = launch;
  const year = net.getUTCFullYear();
  switch (precision.kind) {
    case 'time':
      return { date: formatDay(net), detail: formatClock(net) };
    case 'day':
      return { date: formatDay(net), detail: 'Time not set' };
    case 'week':
      return { date: `Week of ${MONTHS[net.getUTCMonth()] ?? ''} ${net.getUTCDate()}`, detail: 'Day not set' };
    case 'month':
      return { date: `${MONTHS[net.getUTCMonth()] ?? ''} ${year}`, detail: 'Day not set' };
    case 'period':
      return { date: precision.label === '' ? String(year) : `${precision.label} ${year}`, detail: 'Day not set' };
  }
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * Time left to liftoff, only when the time or day is known. Returns visible
 * text in mission notation and a spoken version for screen readers.
 */
export function countdown(
  launch: Pick<PageLaunch, 'net' | 'precision'>,
  now: Date,
): { readonly visible: string; readonly spoken: string } | null {
  const left = launch.net.getTime() - now.getTime();
  if (launch.precision.kind === 'time') {
    if (left <= 0) return { visible: 'T+', spoken: 'Liftoff time has passed' };
    const days = Math.floor(left / DAY);
    const hours = Math.floor((left % DAY) / HOUR);
    const minutes = Math.floor((left % HOUR) / MINUTE);
    const pad = (value: number) => String(value).padStart(2, '0');
    return {
      visible: `T−${days}d ${pad(hours)}h ${pad(minutes)}m`,
      spoken: `${plural(days, 'day')}, ${plural(hours, 'hour')}, ${plural(minutes, 'minute')} to liftoff`,
    };
  }
  if (launch.precision.kind === 'day') {
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const days = Math.round((launch.net.getTime() - today) / DAY);
    if (days < 0) return null;
    if (days === 0) return { visible: 'Today', spoken: 'Today' };
    return { visible: `In ${plural(days, 'day')}`, spoken: `In ${plural(days, 'day')}` };
  }
  return null;
}

function plural(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? '' : 's'}`;
}

export type TypeFilter = Category | 'all';

export function matchesFilter(launch: PageLaunch, filter: TypeFilter, query: string): boolean {
  if (filter !== 'all' && !launch.categories.has(filter)) return false;
  const needle = query.trim().toLowerCase();
  if (needle === '') return true;
  return [launch.name, launch.rocket, launch.pad].some((value) => value?.toLowerCase().includes(needle) ?? false);
}

/** The first launch that has not lifted off and whose day is known. */
export function nextLaunch(launches: readonly PageLaunch[], now: Date): PageLaunch | null {
  return (
    launches.find(
      (launch) =>
        (launch.precision.kind === 'time' && launch.net > now) ||
        (launch.precision.kind === 'day' && countdown(launch, now) !== null),
    ) ?? null
  );
}

export const CATEGORY_LABELS: Readonly<Record<Category, string>> = {
  starship: 'Starship',
  starlink: 'Starlink',
  crewed: 'Crewed',
  artemis: 'Artemis',
  major: 'Major',
};

export type LoadFailure =
  | { readonly kind: 'rate_limited' }
  | { readonly kind: 'http'; readonly status: number }
  | { readonly kind: 'network' }
  | { readonly kind: 'unreadable' };

export function failureMessage(failure: LoadFailure): string {
  switch (failure.kind) {
    case 'rate_limited':
      return 'Launch Library 2 limits how often its free API can be called from one network, and this one has reached the limit. Try again in a few minutes.';
    case 'http':
      return `Launch Library 2 answered with HTTP ${failure.status}. Try again in a few minutes.`;
    case 'network':
      return 'The request to Launch Library 2 did not complete. Check your connection and try again.';
    case 'unreadable':
      return 'Launch Library 2 sent a response this page cannot read. Try again in a few minutes.';
  }
}

export async function loadLaunches(
  fetchJson: (url: string) => Promise<Response>,
): Promise<{ readonly ok: true; readonly list: LaunchList } | { readonly ok: false; readonly failure: LoadFailure }> {
  let response: Response;
  try {
    response = await fetchJson(LAUNCHES_URL);
  } catch {
    return { ok: false, failure: { kind: 'network' } };
  }
  if (response.status === 429) return { ok: false, failure: { kind: 'rate_limited' } };
  if (!response.ok) return { ok: false, failure: { kind: 'http', status: response.status } };
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    return { ok: false, failure: { kind: 'unreadable' } };
  }
  const list = parseLaunchList(json);
  return list === null ? { ok: false, failure: { kind: 'unreadable' } } : { ok: true, list };
}
