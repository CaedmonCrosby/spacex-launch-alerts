export type UtcDay = string & { readonly __brand: 'UtcDay' };

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isUtcDay(value: string): value is UtcDay {
  return DAY_PATTERN.test(value) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);
}

export function utcDayOf(date: Date): UtcDay {
  const day = date.toISOString().slice(0, 10);
  if (!isUtcDay(day)) throw new RangeError(`Not a calendar day: ${day}`);
  return day;
}

export function startOfUtcDay(day: UtcDay): Date {
  return new Date(`${day}T00:00:00Z`);
}

export function addDays(day: UtcDay, days: number): UtcDay {
  return utcDayOf(new Date(startOfUtcDay(day).getTime() + days * MS_PER_DAY));
}
