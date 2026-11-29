import { addDays } from '@hle/shared';

export const PERIODS = [
  { days: 7, label: 'Last 7 days' },
  { days: 30, label: 'Last 30 days' },
  { days: 90, label: 'Last 90 days' },
] as const;

/** Today's date (YYYY-MM-DD) on a hotel's clock, or the browser's when no hotel is chosen. */
export function todayIn(timeZone?: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** The last `days` days, today included. */
export function lastDays(days: number, timeZone?: string): { from: string; to: string } {
  const to = todayIn(timeZone);
  return { from: addDays(to, -(days - 1)), to };
}

const hoursFmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const intFmt = new Intl.NumberFormat();

/** "35 min", "12.5 h", "1,204 h". */
export function formatViewing(seconds: number): string {
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  const hours = seconds / 3600;
  return `${hours >= 100 ? intFmt.format(Math.round(hours)) : hoursFmt.format(hours)} h`;
}

export const formatCount = (n: number) => intFmt.format(n);
export const formatPercent = (p: number | null) => (p === null ? '—' : `${hoursFmt.format(p)}%`);
export const hoursOf = (seconds: number) => Math.round((seconds / 360)) / 10;

/** Change against the previous period in percent; null when there is nothing to compare with. */
export function change(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

const dayFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const longDayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
export const dayLabel = (date: string) => dayFmt.format(new Date(`${date}T00:00:00Z`));
export const longDayLabel = (date: string) => longDayFmt.format(new Date(`${date}T00:00:00Z`));
export const hourLabel = (hour: number) => `${String(hour).padStart(2, '0')}:00`;
