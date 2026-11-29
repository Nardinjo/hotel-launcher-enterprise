import type { Knex } from 'knex';
import { db, type DbOrTrx } from '../database/knex.js';
import { applyHotelScope, type HotelScope } from '../services/hotel-scope.js';

type Ts = string | Date;
type Num = number | string | null;

export interface UsageEventRow {
  device_id: string;
  event_id: string;
  hotel_id: string;
  room_id: string | null;
  kind: string;
  subject: string;
  label: string;
  started_at: string;
  seconds: number;
  local_date: string;
  local_hour: number;
  received_at: string;
}

export interface AnalyticsHotelRow {
  id: string;
  timezone: string;
}

export interface UsageTotalsRow {
  viewing_seconds: Num;
  channel_sessions: Num;
  app_launches: Num;
  active_tvs: Num;
}

export interface UsageDayRow {
  local_date: string;
  viewing_seconds: Num;
  app_launches: Num;
  active_tvs: Num;
}

export interface UsageHourRow {
  local_hour: Num;
  viewing_seconds: Num;
}

export interface ChannelUsageRow {
  subject: string;
  label: string;
  viewing_seconds: Num;
  sessions: Num;
  tvs: Num;
}

export interface AppUsageRow {
  subject: string;
  label: string;
  launches: Num;
  tvs: Num;
}

export interface StaySpanRow {
  room_id: string;
  checked_in_at: Ts;
  checked_out_at: Ts | null;
}

/** Rows per INSERT; keeps SQLite under its bound-variable limit. */
const INSERT_CHUNK = 50;

/** The first hour of a session keeps the TV's id; later hours are "<id>#n". */
const FIRST_SEGMENT = "event_id NOT LIKE '%#%'";
const VIEWING = "SUM(CASE WHEN kind = 'channel' THEN seconds ELSE 0 END)";

/** Usage events from TVs and the stay and message figures that reports put beside them. */
export class AnalyticsRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  /** Of these event ids, the ones the TV already uploaded. */
  async existingEventIds(deviceId: string, eventIds: string[]): Promise<Set<string>> {
    const found = new Set<string>();
    for (let i = 0; i < eventIds.length; i += 500) {
      const rows: { event_id: string }[] = await this.conn('usage_events').where('device_id', deviceId).whereIn('event_id', eventIds.slice(i, i + 500)).select('event_id');
      for (const r of rows) found.add(r.event_id);
    }
    return found;
  }

  async insert(rows: UsageEventRow[]): Promise<void> {
    for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
      await this.conn('usage_events').insert(rows.slice(i, i + INSERT_CHUNK)).onConflict(['device_id', 'event_id']).ignore();
    }
  }

  async purge(beforeIso: string): Promise<number> {
    return this.conn('usage_events').where('started_at', '<', beforeIso).delete();
  }

  /** The hotels a report covers: one, or every hotel in scope. */
  hotels(scope: HotelScope, hotelId?: string): Promise<AnalyticsHotelRow[]> {
    const q = this.conn('hotels').select('id', 'timezone').orderBy('id');
    if (hotelId) q.where('id', hotelId);
    return applyHotelScope(q, 'id', scope);
  }

  private usage(hotelIds: string[], from: string, to: string): Knex.QueryBuilder {
    return this.conn('usage_events').whereIn('hotel_id', hotelIds).andWhere('local_date', '>=', from).andWhere('local_date', '<=', to);
  }

  async totals(hotelIds: string[], from: string, to: string): Promise<UsageTotalsRow> {
    const row = await this.usage(hotelIds, from, to)
      .select(
        this.conn.raw(`${VIEWING} as viewing_seconds`),
        this.conn.raw(`SUM(CASE WHEN kind = 'channel' AND ${FIRST_SEGMENT} THEN 1 ELSE 0 END) as channel_sessions`),
        this.conn.raw(`SUM(CASE WHEN kind = 'app' THEN 1 ELSE 0 END) as app_launches`),
        this.conn.raw('COUNT(DISTINCT device_id) as active_tvs'),
      )
      .first();
    return row ?? { viewing_seconds: 0, channel_sessions: 0, app_launches: 0, active_tvs: 0 };
  }

  daily(hotelIds: string[], from: string, to: string): Promise<UsageDayRow[]> {
    return this.usage(hotelIds, from, to)
      .groupBy('local_date')
      .orderBy('local_date')
      .select(
        'local_date',
        this.conn.raw(`${VIEWING} as viewing_seconds`),
        this.conn.raw(`SUM(CASE WHEN kind = 'app' THEN 1 ELSE 0 END) as app_launches`),
        this.conn.raw('COUNT(DISTINCT device_id) as active_tvs'),
      );
  }

  hourly(hotelIds: string[], from: string, to: string): Promise<UsageHourRow[]> {
    return this.usage(hotelIds, from, to).where('kind', 'channel').groupBy('local_hour').orderBy('local_hour').select('local_hour', this.conn.raw('SUM(seconds) as viewing_seconds'));
  }

  /** Channels by viewing time; `limit` null lists them all. */
  channels(hotelIds: string[], from: string, to: string, limit: number | null): Promise<ChannelUsageRow[]> {
    const q = this.usage(hotelIds, from, to)
      .where('kind', 'channel')
      .groupBy('subject')
      .select(
        'subject',
        this.conn.raw('MAX(label) as label'),
        this.conn.raw('SUM(seconds) as viewing_seconds'),
        this.conn.raw(`SUM(CASE WHEN ${FIRST_SEGMENT} THEN 1 ELSE 0 END) as sessions`),
        this.conn.raw('COUNT(DISTINCT device_id) as tvs'),
      )
      .orderByRaw('SUM(seconds) DESC, subject ASC');
    return limit === null ? q : q.limit(limit);
  }

  /** Apps by launches; `limit` null lists them all. */
  apps(hotelIds: string[], from: string, to: string, limit: number | null): Promise<AppUsageRow[]> {
    const q = this.usage(hotelIds, from, to)
      .where('kind', 'app')
      .groupBy('subject')
      .select('subject', this.conn.raw('MAX(label) as label'), this.conn.raw('COUNT(*) as launches'), this.conn.raw('COUNT(DISTINCT device_id) as tvs'))
      .orderByRaw('COUNT(*) DESC, subject ASC');
    return limit === null ? q : q.limit(limit);
  }

  async roomCount(hotelIds: string[]): Promise<number> {
    const row = await this.conn('rooms').whereIn('hotel_id', hotelIds).count<{ n: Num }[]>({ n: '*' }).first();
    return Number(row?.n ?? 0);
  }

  async tvCount(hotelIds: string[]): Promise<number> {
    const row = await this.conn('devices').whereIn('hotel_id', hotelIds).count<{ n: Num }[]>({ n: '*' }).first();
    return Number(row?.n ?? 0);
  }

  /** Stays of one hotel that were open at any time in [fromIso, toIso). */
  staysBetween(hotelId: string, fromIso: string, toIso: string): Promise<StaySpanRow[]> {
    return this.conn('room_stays')
      .where('hotel_id', hotelId)
      .andWhere('checked_in_at', '<', toIso)
      .andWhere((q) => q.whereNull('checked_out_at').orWhere('checked_out_at', '>=', fromIso))
      .select('room_id', 'checked_in_at', 'checked_out_at');
  }

  /** TVs a hotel's messages sent in [fromIso, toIso) reached, and how many guests opened them. */
  async messageCounts(hotelId: string, fromIso: string, toIso: string): Promise<{ delivered: number; read: number }> {
    const row = await this.conn('message_recipients as r')
      .join('guest_messages as m', 'm.id', 'r.message_id')
      .where('m.hotel_id', hotelId)
      .andWhere('m.sent_at', '>=', fromIso)
      .andWhere('m.sent_at', '<', toIso)
      .select(
        this.conn.raw('SUM(CASE WHEN r.delivered_at IS NOT NULL THEN 1 ELSE 0 END) as delivered'),
        this.conn.raw('SUM(CASE WHEN r.read_at IS NOT NULL THEN 1 ELSE 0 END) as read_count'),
      )
      .first<{ delivered: Num; read_count: Num } | undefined>();
    return { delivered: Number(row?.delivered ?? 0), read: Number(row?.read_count ?? 0) };
  }
}
