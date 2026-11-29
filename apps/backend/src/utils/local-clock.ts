import { localDate, zonedStartOfDay } from './time.js';

/** The hotel's wall clock now: YYYY-MM-DD and HH:mm in its time zone. */
export function localNow(timeZone: string, at: Date = new Date()): { date: string; time: string } {
  const time = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
  return { date: localDate(timeZone, at), time };
}

/** The instant a hotel-local date and HH:mm happen, in milliseconds. */
export function zonedInstant(timeZone: string, date: string, time: string): number {
  return Date.parse(zonedStartOfDay(timeZone, date)) + (Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))) * 60_000;
}
