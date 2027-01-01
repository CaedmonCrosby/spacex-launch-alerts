import { launchIdSchema, type Launch } from '../daily-worker/src/launch-library';
import type { Category } from '../shared/preferences';

let nextId = 1;

export function testLaunch(input: {
  readonly name: string;
  readonly net: string;
  readonly categories?: readonly Category[];
}): Launch {
  return {
    id: launchIdSchema.parse(`00000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`),
    name: input.name,
    rocket: 'Falcon 9 Block 5',
    pad: 'Space Launch Complex 40, Cape Canaveral SFS, FL, USA',
    status: 'Go for Launch',
    net: new Date(input.net),
    netPrecision: 'time',
    categories: new Set(input.categories ?? []),
  };
}
