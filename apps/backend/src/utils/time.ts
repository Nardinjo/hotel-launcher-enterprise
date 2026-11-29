/** Database timestamps are written as ISO-8601 UTC strings and read back as strings (SQLite) or Dates (PostgreSQL). */
export function nowIso(): string {
  return new Date().toISOString();
}

export function toIso(value: string | Date | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function toIsoRequired(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function addSeconds(date: Date, seconds: number): Date {
  return new Date(date.getTime() + seconds * 1000);
}

export function parseJson<T>(value: unknown): T | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return null;
    }
  }
  return value as T;
}

/** Today's date (YYYY-MM-DD) in an IANA time zone, e.g. the hotel's. */
export function localDate(timeZone: string, at: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

/** Milliseconds the zone's clock is ahead of UTC at this instant. */
function zoneOffsetMs(timeZone: string, at: number): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(at))
      .map((x) => [x.type, Number(x.value)]),
  );
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) - Math.floor(at / 1000) * 1000;
}

/**
 * The instant a calendar date (YYYY-MM-DD) begins in an IANA time zone, as ISO. Where the clocks
 * jump forward at midnight (Havana, Santiago) the day begins when they do, at 01:00 local.
 */
export function zonedStartOfDay(timeZone: string, date: string): string {
  const wall = Date.parse(`${date}T00:00:00Z`);
  // Midnight under the offset in force before the day and under the one after it; the earliest that
  // falls on the date is when it begins.
  const candidates = [wall - zoneOffsetMs(timeZone, wall - 14 * 3_600_000), wall - zoneOffsetMs(timeZone, wall + 14 * 3_600_000)].sort((a, b) => a - b);
  const at = candidates.find((c) => localDate(timeZone, new Date(c)) === date) ?? candidates[1]!;
  return new Date(at).toISOString();
}
