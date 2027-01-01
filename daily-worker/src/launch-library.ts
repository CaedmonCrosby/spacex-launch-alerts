import { z } from 'zod';
import type { Fetch } from '../../shared/http';
import type { Category } from '../../shared/preferences';
import { classifyLaunch } from './classify';

export const LAUNCH_LIBRARY_URL = 'https://ll.thespacedevs.com/2.3.0';
const MAX_PAGES = 5;

export const launchIdSchema = z.guid().brand<'LaunchId'>();
export type LaunchId = z.infer<typeof launchIdSchema>;

/**
 * `unconfirmed` means Launch Library only knows the week, month, quarter or
 * year. It sets `net` to the end of that period, so the date is not usable yet.
 */
export type NetPrecision = 'time' | 'day' | 'unconfirmed';

export interface Launch {
  readonly id: LaunchId;
  readonly name: string;
  readonly rocket: string;
  readonly pad: string | null;
  readonly status: string | null;
  readonly net: Date;
  readonly netPrecision: NetPrecision;
  readonly categories: ReadonlySet<Category>;
}

export interface SkippedLaunch {
  readonly id: string | null;
  readonly reason: string;
}

export interface LaunchPage {
  readonly next: string | null;
  readonly launches: readonly Launch[];
  readonly skipped: readonly SkippedLaunch[];
}

const named = z.object({ name: z.string() });

const launchSchema = z.object({
  id: launchIdSchema,
  name: z.string().min(1),
  net: z.iso.datetime({ offset: true }),
  net_precision: z.object({ abbrev: z.string() }).nullish(),
  status: named.nullish(),
  launch_service_provider: named,
  rocket: z.object({
    configuration: z.object({ name: z.string().min(1), full_name: z.string().nullish() }),
    spacecraft_stage: z
      .array(
        z.object({
          launch_crew: z.array(z.unknown()).nullish(),
          spacecraft: z
            .object({ spacecraft_config: z.object({ human_rated: z.boolean().nullish() }).nullish() })
            .nullish(),
        }),
      )
      .nullish(),
  }),
  mission: z.object({ name: z.string().nullish(), type: z.string().nullish() }).nullish(),
  pad: z.object({ name: z.string().nullish(), location: named.nullish() }).nullish(),
  program: z.array(named).nullish(),
});

const pageSchema = z.object({
  next: z.string().nullable(),
  results: z.array(z.unknown()),
});

const TIME_PRECISIONS = new Set(['SEC', 'MIN', 'HR']);
const UNCONFIRMED_PRECISIONS = new Set([
  'WK',
  'M',
  'Q1',
  'Q2',
  'Q3',
  'Q4',
  'H1',
  'H2',
  'Y',
  'FY',
  'DEC',
]);

function netPrecisionFrom(abbrev: string | undefined): NetPrecision {
  if (abbrev === undefined || TIME_PRECISIONS.has(abbrev)) return 'time';
  if (UNCONFIRMED_PRECISIONS.has(abbrev)) return 'unconfirmed';
  return 'day';
}

function padLabel(pad: z.infer<typeof launchSchema>['pad']): string | null {
  const parts = [pad?.name === 'Unknown Pad' ? null : pad?.name, pad?.location?.name].filter(
    (part): part is string => typeof part === 'string' && part.length > 0,
  );
  return parts.length === 0 ? null : parts.join(', ');
}

function displayName(raw: z.infer<typeof launchSchema>): string {
  const missionName = raw.mission?.name;
  if (missionName) return missionName;
  return raw.name.split(' | ').at(-1) ?? raw.name;
}

export function parseLaunchPage(json: unknown): LaunchPage {
  const page = pageSchema.parse(json);
  const launches: Launch[] = [];
  const skipped: SkippedLaunch[] = [];

  for (const item of page.results) {
    const parsed = launchSchema.safeParse(item);
    if (!parsed.success) {
      skipped.push({ id: idOf(item), reason: z.prettifyError(parsed.error) });
      continue;
    }
    const raw = parsed.data;
    if (raw.launch_service_provider.name !== 'SpaceX') {
      skipped.push({ id: raw.id, reason: `provider is ${raw.launch_service_provider.name}` });
      continue;
    }
    launches.push({
      id: raw.id,
      name: displayName(raw),
      rocket: raw.rocket.configuration.full_name ?? raw.rocket.configuration.name,
      pad: padLabel(raw.pad),
      status: raw.status?.name ?? null,
      net: new Date(raw.net),
      netPrecision: netPrecisionFrom(raw.net_precision?.abbrev),
      categories: classifyLaunch({
        name: raw.name,
        missionName: raw.mission?.name ?? null,
        missionType: raw.mission?.type ?? null,
        rocketName: raw.rocket.configuration.name,
        programNames: (raw.program ?? []).map((program) => program.name),
        spacecraft:
          raw.rocket.spacecraft_stage?.map((flight) => ({
            crewListed: (flight.launch_crew ?? []).length > 0,
            humanRated: flight.spacecraft?.spacecraft_config?.human_rated ?? null,
          })) ?? null,
      }),
    });
  }
  return { next: page.next, launches, skipped };
}

function idOf(item: unknown): string | null {
  const parsed = z.object({ id: z.string() }).safeParse(item);
  return parsed.success ? parsed.data.id : null;
}

export async function fetchSpaceXLaunches(input: {
  readonly fetch: Fetch;
  readonly until: Date;
}): Promise<{ readonly launches: readonly Launch[]; readonly skipped: readonly SkippedLaunch[] }> {
  const params = new URLSearchParams({
    format: 'json',
    mode: 'detailed',
    limit: '100',
    lsp__name: 'SpaceX',
    net__lte: input.until.toISOString(),
  });
  let url: string | null = `${LAUNCH_LIBRARY_URL}/launches/upcoming/?${params.toString()}`;
  const launches: Launch[] = [];
  const skipped: SkippedLaunch[] = [];

  for (let pageNumber = 1; url !== null; pageNumber++) {
    if (pageNumber > MAX_PAGES) throw new Error(`Launch Library returned more than ${MAX_PAGES} pages`);
    if (!url.startsWith(`${LAUNCH_LIBRARY_URL}/`)) throw new Error(`Unexpected next page URL: ${url}`);
    const response = await input.fetch(url, { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`Launch Library responded ${response.status}`);
    const page = parseLaunchPage(await response.json());
    launches.push(...page.launches);
    skipped.push(...page.skipped);
    url = page.next;
  }
  return { launches, skipped };
}
