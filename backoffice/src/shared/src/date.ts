const kigaliFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Kigali', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});

function parts(date: Date): Record<string, string> {
  return Object.fromEntries(kigaliFormatter.formatToParts(date).filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
}

export function toVsdcDateTime(date: Date = new Date()): string {
  const value = parts(date);
  return `${value.year}${value.month}${value.day}${value.hour}${value.minute}${value.second}`;
}

export function toVsdcDate(date: Date = new Date()): string {
  const value = parts(date);
  return `${value.year}${value.month}${value.day}`;
}

/** Calendar parts of a moment in the business time zone (Africa/Kigali). month is 1–12. */
export function kigaliDateParts(date: Date = new Date()): { year: number; month: number; day: number; hour: number } {
  const value = parts(date);
  return { year: Number(value.year), month: Number(value.month), day: Number(value.day), hour: Number(value.hour) };
}

/** Africa/Kigali is UTC+2 all year (no daylight saving). */
const KIGALI_OFFSET_MS = 2 * 60 * 60 * 1000;

/** Start of a Kigali calendar day (yyyy-MM-dd) as a UTC instant. */
export function kigaliDayStart(isoDate: string): Date {
  const [year, month, day] = isoDate.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day) - KIGALI_OFFSET_MS);
}

/** Kigali calendar day (yyyy-MM-dd) of an instant. */
export function toKigaliIsoDate(date: Date = new Date()): string {
  const value = parts(date);
  return `${value.year}-${value.month}-${value.day}`;
}

/** First and last Kigali calendar day (yyyy-MM-dd) of the month containing `date`. */
export function kigaliMonthRange(date: Date = new Date()): { from: string; to: string } {
  const { year, month } = kigaliDateParts(date);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, '0');
  return { from: `${year}-${mm}-01`, to: `${year}-${mm}-${String(last).padStart(2, '0')}` };
}

/** Adds whole days to a yyyy-MM-dd date. */
export function addDaysIso(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/**
 * Parses a VSDC date-time (yyyyMMddHHmmss, Africa/Kigali) into a UTC instant; null when malformed
 * (wrong length, or a calendar value that does not exist such as 20260231…).
 */
export function fromVsdcDateTime(value: string | null | undefined): Date | null {
  if (!value || !/^\d{14}$/.test(value)) return null;
  const [year, month, day, hour, minute, second] = [0, 4, 6, 8, 10, 12].map((start, index) => Number(value.slice(start, start + (index === 0 ? 4 : 2)))) as [
    number, number, number, number, number, number,
  ];
  const utc = Date.UTC(year, month - 1, day, hour, minute, second);
  const check = new Date(utc);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day || hour > 23 || minute > 59 || second > 59) return null;
  return new Date(utc - KIGALI_OFFSET_MS);
}
