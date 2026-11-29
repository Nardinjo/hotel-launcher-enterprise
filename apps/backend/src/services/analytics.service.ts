import {
  ANALYTICS_RANGE_MAX_DAYS,
  ANALYTICS_TOP_LIMIT,
  USAGE_MAX_AGE_DAYS,
  addDays,
  dateRange,
  daysBetween,
  localClock,
  type AnalyticsApp,
  type AnalyticsChannel,
  type AnalyticsDay,
  type AnalyticsExport,
  type AnalyticsHour,
  type AnalyticsParams,
  type AnalyticsReport,
  type AnalyticsTotals,
  type UsageEventInput,
  type UsageUploadResult,
} from '@hle/shared';
import { AnalyticsRepository, type AnalyticsHotelRow, type StaySpanRow, type UsageEventRow } from '../repositories/analytics.repository.js';
import { DeviceRepository } from '../repositories/device.repository.js';
import { HotelRepository } from '../repositories/hotel.repository.js';
import { Errors } from '../utils/errors.js';
import { localDate, nowIso, toIsoRequired, zonedStartOfDay } from '../utils/time.js';
import { assertHotelAccess, type HotelScope } from './hotel-scope.js';
import { settingsService } from './settings.service.js';

const DAY_MS = 86_400_000;
/** TV clocks may run a little ahead of the server's. */
const CLOCK_SKEW_MS = 5 * 60_000;

export interface UsageSegment {
  startMs: number;
  seconds: number;
  date: string;
  hour: number;
}

/**
 * Cuts a session where the hotel's clock reaches a new hour, so viewing that runs from 21:40
 * to 23:10 counts 20, 60 and 10 minutes against 21, 22 and 23 o'clock. Zero-second events (app
 * launches) give one segment.
 */
export function splitByHour(startMs: number, seconds: number, timeZone: string): UsageSegment[] {
  const out: UsageSegment[] = [];
  let at = startMs;
  let left = Math.max(0, Math.round(seconds));
  do {
    const clock = localClock(timeZone, new Date(at));
    const intoHour = (clock.minute % 60) * 60 + Math.floor((at % 60_000) / 1000);
    const part = Math.min(left, 3600 - intoHour);
    out.push({ startMs: at, seconds: part, date: clock.date, hour: Math.floor(clock.minute / 60) });
    at += part * 1000;
    left -= part;
  } while (left > 0);
  return out;
}

/**
 * Room nights with a guest per hotel-local date: a stay fills each night from check-in to
 * check-out, a same-day stay fills its one date, and an open stay runs to today.
 */
export function occupiedNights(stays: StaySpanRow[], timeZone: string, from: string, to: string, today: string): Map<string, number> {
  const rooms = new Map<string, Set<string>>();
  for (const s of stays) {
    const first = localDate(timeZone, new Date(toIsoRequired(s.checked_in_at)));
    const out = s.checked_out_at === null ? addDays(today, 1) : localDate(timeZone, new Date(toIsoRequired(s.checked_out_at)));
    const last = out > first ? addDays(out, -1) : first;
    const start = first < from ? from : first;
    const end = last > to ? to : last;
    for (let d = start; d <= end; d = addDays(d, 1)) {
      const set = rooms.get(d) ?? new Set<string>();
      set.add(s.room_id);
      rooms.set(d, set);
    }
  }
  return new Map([...rooms].map(([d, set]) => [d, set.size]));
}

const n = (v: unknown) => Number(v ?? 0);
const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

interface PeriodFacts {
  usage: Awaited<ReturnType<AnalyticsRepository['totals']>>;
  nights: Map<string, number>;
  messages: { delivered: number; read: number };
}

export class AnalyticsService {
  constructor(
    private readonly repo = new AnalyticsRepository(),
    private readonly devices = new DeviceRepository(),
    private readonly hotelRepo = new HotelRepository(),
  ) {}

  /** Stores what a TV recorded. Retried uploads are recognised by event id. */
  async ingest(deviceId: string, events: UsageEventInput[], now = new Date()): Promise<UsageUploadResult> {
    const device = await this.devices.findById(deviceId);
    const hotel = device?.hotel_id ? await this.hotelRepo.findById(device.hotel_id) : undefined;
    if (!device || !hotel) return { accepted: 0, duplicates: 0, ignored: events.length };

    const nowMs = now.getTime();
    const oldest = nowMs - USAGE_MAX_AGE_DAYS * DAY_MS;
    const fresh = events.filter((e) => {
      const start = Date.parse(e.startedAt);
      return start >= oldest && start + e.seconds * 1000 <= nowMs + CLOCK_SKEW_MS;
    });
    const unique = [...new Map(fresh.map((e) => [e.id, e])).values()];
    const known = await this.repo.existingEventIds(deviceId, unique.map((e) => e.id));
    const incoming = unique.filter((e) => !known.has(e.id));

    const receivedAt = nowIso();
    const rows: UsageEventRow[] = incoming.flatMap((e) =>
      splitByHour(Date.parse(e.startedAt), e.kind === 'app' ? 0 : e.seconds, hotel.timezone).map((s, i) => ({
        device_id: deviceId,
        event_id: i === 0 ? e.id : `${e.id}#${i}`,
        hotel_id: hotel.id,
        room_id: device.room_id,
        kind: e.kind,
        subject: e.subject,
        label: e.label || e.subject,
        started_at: new Date(s.startMs).toISOString(),
        seconds: s.seconds,
        local_date: s.date,
        local_hour: s.hour,
        received_at: receivedAt,
      })),
    );
    await this.repo.insert(rows);
    return { accepted: incoming.length, duplicates: unique.length - incoming.length + (fresh.length - unique.length), ignored: events.length - fresh.length };
  }

  private async scope(scope: HotelScope, params: AnalyticsParams): Promise<{ hotels: AnalyticsHotelRow[]; days: number }> {
    if (params.from > params.to) throw Errors.validation([{ path: 'to', message: 'Pick a day on or after the first day' }]);
    const days = daysBetween(params.from, params.to);
    if (days > ANALYTICS_RANGE_MAX_DAYS) throw Errors.validation([{ path: 'from', message: `A report covers at most ${ANALYTICS_RANGE_MAX_DAYS} days` }]);
    if (params.hotelId) assertHotelAccess(scope, params.hotelId);
    const hotels = await this.repo.hotels(scope, params.hotelId);
    if (params.hotelId && hotels.length === 0) throw Errors.notFound('Hotel');
    return { hotels, days };
  }

  private async facts(hotels: AnalyticsHotelRow[], from: string, to: string, now: Date): Promise<PeriodFacts> {
    const ids = hotels.map((h) => h.id);
    const nights = new Map<string, number>();
    let delivered = 0;
    let read = 0;
    for (const h of hotels) {
      const startIso = zonedStartOfDay(h.timezone, from);
      const endIso = zonedStartOfDay(h.timezone, addDays(to, 1));
      const stays = await this.repo.staysBetween(h.id, startIso, endIso);
      for (const [d, count] of occupiedNights(stays, h.timezone, from, to, localDate(h.timezone, now))) nights.set(d, (nights.get(d) ?? 0) + count);
      const m = await this.repo.messageCounts(h.id, startIso, endIso);
      delivered += m.delivered;
      read += m.read;
    }
    return { usage: await this.repo.totals(ids, from, to), nights, messages: { delivered, read } };
  }

  private totals(f: PeriodFacts, rooms: number, days: number): AnalyticsTotals {
    const roomNights = [...f.nights.values()].reduce((a, b) => a + b, 0);
    return {
      viewingSeconds: n(f.usage.viewing_seconds),
      channelSessions: n(f.usage.channel_sessions),
      appLaunches: n(f.usage.app_launches),
      activeTvs: n(f.usage.active_tvs),
      roomNights,
      occupancyPercent: percent(roomNights, rooms * days),
      messagesDelivered: f.messages.delivered,
      messagesRead: f.messages.read,
    };
  }

  async report(scope: HotelScope, params: AnalyticsParams, now = new Date()): Promise<AnalyticsReport> {
    const { hotels, days } = await this.scope(scope, params);
    const ids = hotels.map((h) => h.id);
    const { from, to } = params;
    const prevFrom = addDays(from, -days);
    const prevTo = addDays(from, -1);

    const [rooms, tvs, current, previous, dailyRows, hourRows, channelRows, appRows] = await Promise.all([
      this.repo.roomCount(ids),
      this.repo.tvCount(ids),
      this.facts(hotels, from, to, now),
      this.facts(hotels, prevFrom, prevTo, now),
      this.repo.daily(ids, from, to),
      this.repo.hourly(ids, from, to),
      this.repo.channels(ids, from, to, ANALYTICS_TOP_LIMIT),
      this.repo.apps(ids, from, to, ANALYTICS_TOP_LIMIT),
    ]);

    const totals = this.totals(current, rooms, days);
    const byDate = new Map(dailyRows.map((r) => [r.local_date, r]));
    const daily: AnalyticsDay[] = dateRange(from, to).map((date) => {
      const r = byDate.get(date);
      const occupied = current.nights.get(date) ?? 0;
      return {
        date,
        viewingSeconds: n(r?.viewing_seconds),
        appLaunches: n(r?.app_launches),
        activeTvs: n(r?.active_tvs),
        occupiedRooms: occupied,
        occupancyPercent: percent(occupied, rooms),
      };
    });
    const byHour = new Map(hourRows.map((r) => [n(r.local_hour), n(r.viewing_seconds)]));
    const hourly: AnalyticsHour[] = Array.from({ length: 24 }, (_, hour) => ({ hour, viewingSeconds: byHour.get(hour) ?? 0 }));

    return {
      hotelId: params.hotelId ?? null,
      from,
      to,
      days,
      rooms,
      tvs,
      totals,
      previous: { ...this.totals(previous, rooms, days), from: prevFrom, to: prevTo },
      daily,
      hourly,
      channels: channelRows.map((r) => this.toChannel(r, totals.viewingSeconds)),
      apps: appRows.map((r): AnalyticsApp => ({ subject: r.subject, label: r.label, launches: n(r.launches), tvs: n(r.tvs) })),
    };
  }

  private toChannel(r: Awaited<ReturnType<AnalyticsRepository['channels']>>[number], all: number): AnalyticsChannel {
    const seconds = n(r.viewing_seconds);
    return { label: r.label, viewingSeconds: seconds, sessions: n(r.sessions), tvs: n(r.tvs), sharePercent: percent(seconds, all) ?? 0 };
  }

  /** A report table as CSV rows, header first. */
  async export(scope: HotelScope, params: AnalyticsParams, kind: AnalyticsExport): Promise<(string | number | null)[][]> {
    if (kind === 'daily') {
      const r = await this.report(scope, params);
      return [
        ['date', 'viewing_hours', 'app_launches', 'active_tvs', 'occupied_rooms', 'occupancy_percent'],
        ...r.daily.map((d) => [d.date, hours(d.viewingSeconds), d.appLaunches, d.activeTvs, d.occupiedRooms, d.occupancyPercent]),
      ];
    }
    const { hotels } = await this.scope(scope, params);
    const ids = hotels.map((h) => h.id);
    if (kind === 'channels') {
      const rows = await this.repo.channels(ids, params.from, params.to, null);
      const all = rows.reduce((a, r) => a + n(r.viewing_seconds), 0);
      return [
        ['channel', 'viewing_hours', 'sessions', 'tvs', 'share_percent'],
        ...rows.map((r) => this.toChannel(r, all)).map((c) => [c.label, hours(c.viewingSeconds), c.sessions, c.tvs, c.sharePercent]),
      ];
    }
    const rows = await this.repo.apps(ids, params.from, params.to, null);
    return [['package', 'app', 'launches', 'tvs'], ...rows.map((r) => [r.subject, r.label, n(r.launches), n(r.tvs)])];
  }

  /** Drops usage past its retention; run by the hourly maintenance job. */
  async purge(now = new Date()): Promise<number> {
    const days = (await settingsService.current()).usageRetentionDays;
    return this.repo.purge(new Date(now.getTime() - days * DAY_MS).toISOString());
  }
}

const hours = (seconds: number) => Math.round((seconds / 3600) * 100) / 100;

export const analyticsService = new AnalyticsService();
