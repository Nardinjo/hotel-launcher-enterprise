/**
 * Phase 15: usage analytics. TVs record what guests watch and open and upload it in batches;
 * the server keeps it per hotel-local day and hour and builds reports from it together with
 * stays (occupancy) and guest messages (read rate).
 */

export const USAGE_KINDS = ['channel', 'app'] as const;
export type UsageKind = (typeof USAGE_KINDS)[number];

/** Most events one upload may carry. */
export const USAGE_BATCH_MAX = 500;
/** A viewing session longer than this is rejected as a clock error. */
export const USAGE_SESSION_MAX_SECONDS = 86_400;
/** Events older than this when they reach the server are dropped. */
export const USAGE_MAX_AGE_DAYS = 30;
/** How long usage is kept on the server. */
export const USAGE_RETENTION_DAYS = 400;
/** Longest report period. */
export const ANALYTICS_RANGE_MAX_DAYS = 366;
/** Channels and apps listed in a report. */
export const ANALYTICS_TOP_LIMIT = 10;
export const ANALYTICS_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** One thing a TV recorded. Channel sessions carry their length; app launches have 0 seconds. */
export interface UsageEventInput {
  /** Unique per TV, so a retried upload is not counted twice. */
  id: string;
  kind: UsageKind;
  /** Channel id or app package name. */
  subject: string;
  /** Channel or app name as the guest saw it. */
  label: string;
  startedAt: string;
  seconds: number;
}

export interface UsageUpload {
  events: UsageEventInput[];
}

export interface UsageUploadResult {
  accepted: number;
  /** Already received in an earlier upload. */
  duplicates: number;
  /** Too old, from the future, or sent by a TV that is not in a hotel. */
  ignored: number;
}

export interface AnalyticsParams {
  hotelId?: string;
  /** First and last day of the report, inclusive, as the hotel's calendar shows them. */
  from: string;
  to: string;
}

export interface AnalyticsTotals {
  viewingSeconds: number;
  channelSessions: number;
  appLaunches: number;
  /** TVs that recorded any viewing or app launch. */
  activeTvs: number;
  /** Room nights with a guest. */
  roomNights: number;
  /** Room nights with a guest out of all room nights; null without rooms. */
  occupancyPercent: number | null;
  messagesDelivered: number;
  messagesRead: number;
}

export interface AnalyticsDay {
  date: string;
  viewingSeconds: number;
  appLaunches: number;
  activeTvs: number;
  occupiedRooms: number;
  occupancyPercent: number | null;
}

export interface AnalyticsHour {
  /** 0–23 on the hotel's clock. */
  hour: number;
  viewingSeconds: number;
}

/** Channels are counted by name, so the same channel in several hotels' lineups is one row. */
export interface AnalyticsChannel {
  label: string;
  viewingSeconds: number;
  sessions: number;
  tvs: number;
  /** Share of all viewing in the period. */
  sharePercent: number;
}

export interface AnalyticsApp {
  subject: string;
  label: string;
  launches: number;
  tvs: number;
}

export interface AnalyticsReport {
  hotelId: string | null;
  from: string;
  to: string;
  days: number;
  rooms: number;
  tvs: number;
  totals: AnalyticsTotals;
  /** The same number of days just before `from`. */
  previous: AnalyticsTotals & { from: string; to: string };
  daily: AnalyticsDay[];
  hourly: AnalyticsHour[];
  channels: AnalyticsChannel[];
  apps: AnalyticsApp[];
}

export const ANALYTICS_EXPORTS = ['daily', 'channels', 'apps'] as const;
export type AnalyticsExport = (typeof ANALYTICS_EXPORTS)[number];

/** YYYY-MM-DD plus `days` (may be negative). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Days from `from` to `to`, both included. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

/** Every date from `from` to `to`, inclusive. */
export function dateRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
