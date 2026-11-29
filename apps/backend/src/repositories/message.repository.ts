import type { Knex } from 'knex';
import type { MessageStatus } from '@hle/shared';
import { db, type DbOrTrx } from '../database/knex.js';
import { applyHotelScope, type HotelScope } from '../services/hotel-scope.js';
import { paginate, type PageRequest } from '../utils/pagination.js';

type Ts = string | Date;

export interface GuestMessageRow {
  id: string;
  hotel_id: string;
  kind: string;
  title: string;
  body: string;
  translations: string;
  audience: string;
  room_ids: string;
  floors: string;
  audience_label: string;
  status: 'scheduled' | 'sent' | 'withdrawn';
  send_at: Ts | null;
  sent_at: Ts | null;
  expires_at: Ts;
  rooms_without_tv: number;
  withdrawn_at: Ts | null;
  withdrawn_by: string | null;
  created_by: string | null;
  created_at: Ts;
}

export interface GuestMessageListRow extends GuestMessageRow {
  hotel_name: string;
  created_by_email: string | null;
  withdrawn_by_email: string | null;
}

export interface MessageRecipientRow {
  message_id: string;
  device_id: string;
  room_id: string | null;
  room_number: string | null;
  stay_id: string | null;
  guest_name: string | null;
  delivered_at: Ts | null;
  read_at: Ts | null;
}

export interface MessageRecipientListRow extends MessageRecipientRow {
  device_name: string;
  device_status: 'online' | 'warning' | 'offline';
  /** 1 when the stay it was sent to has ended. */
  checked_out: number | boolean;
}

export interface RecipientCountRow {
  message_id: string;
  tvs: number | string;
  delivered: number | string;
  read_count: number | string;
}

/** A device's view of a message: the message plus this TV's delivery. */
export interface DeviceMessageRow extends GuestMessageRow {
  read_at: Ts | null;
  delivered_at: Ts | null;
}

export interface MessageTemplateRow {
  id: string;
  name: string;
  kind: string;
  title: string;
  body: string;
  translations: string;
  updated_by: string | null;
  created_at: Ts;
  updated_at: Ts;
}

export interface MessageTemplateListRow extends MessageTemplateRow {
  updated_by_email: string | null;
}

/** A TV a message can reach, with its room and the room's current guest. */
export interface AudienceDeviceRow {
  device_id: string;
  room_id: string | null;
  room_number: string | null;
  stay_id: string | null;
  guest_name: string | null;
}

export class MessageRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  withTransaction(trx: Knex.Transaction): MessageRepository {
    return new MessageRepository(trx);
  }

  // ---- Messages ----

  private messages(scope: HotelScope) {
    const q = this.conn('guest_messages as m')
      .join('hotels as h', 'h.id', 'm.hotel_id')
      .leftJoin('users as cu', 'cu.id', 'm.created_by')
      .leftJoin('users as wu', 'wu.id', 'm.withdrawn_by')
      .select('m.*', 'h.name as hotel_name', 'cu.email as created_by_email', 'wu.email as withdrawn_by_email');
    return applyHotelScope(q, 'm.hotel_id', scope);
  }

  find(scope: HotelScope, id: string): Promise<GuestMessageListRow | undefined> {
    return this.messages(scope).where('m.id', id).first();
  }

  list<Out>(scope: HotelScope, filter: { hotelId?: string; status?: MessageStatus }, page: PageRequest, now: string, map: (rows: GuestMessageListRow[]) => Promise<Out[]>) {
    const q = this.messages(scope);
    if (filter.hotelId) q.where('m.hotel_id', filter.hotelId);
    if (filter.status === 'sent') q.where('m.status', 'sent').where('m.expires_at', '>', now);
    else if (filter.status === 'expired') q.where('m.status', 'sent').where('m.expires_at', '<=', now);
    else if (filter.status) q.where('m.status', filter.status);
    // Scheduled messages first (by when they go), then the rest newest first.
    q.orderByRaw(`CASE WHEN m.status = 'scheduled' THEN 0 ELSE 1 END`);
    return paginate<GuestMessageListRow, Out>(q, page, [{ column: 'm.created_at', order: 'desc' }, { column: 'm.id', order: 'asc' }], map);
  }

  async insert(row: GuestMessageRow): Promise<void> {
    await this.conn('guest_messages').insert(row);
  }

  async update(id: string, patch: Partial<GuestMessageRow>): Promise<void> {
    await this.conn('guest_messages').where({ id }).update(patch);
  }

  /**
   * Moves a scheduled message to sent, once: a conditional update, so the scheduler and a second
   * API process never both send it.
   */
  async claimScheduled(id: string, sentAt: string): Promise<boolean> {
    return (await this.conn('guest_messages').where({ id, status: 'scheduled' }).update({ status: 'sent', sent_at: sentAt })) === 1;
  }

  async dueScheduled(now: string): Promise<GuestMessageRow[]> {
    return (await this.conn('guest_messages').where('status', 'scheduled').where('send_at', '<=', now).orderBy('send_at').limit(100)) as GuestMessageRow[];
  }

  // ---- Recipients ----

  async insertRecipients(rows: MessageRecipientRow[]): Promise<void> {
    for (let i = 0; i < rows.length; i += 200) await this.conn('message_recipients').insert(rows.slice(i, i + 200));
  }

  async counts(messageIds: string[]): Promise<Map<string, RecipientCountRow>> {
    if (!messageIds.length) return new Map();
    const rows = (await this.conn('message_recipients')
      .whereIn('message_id', messageIds)
      .groupBy('message_id')
      .select('message_id', this.conn.raw('COUNT(*) as tvs'), this.conn.raw('COUNT(delivered_at) as delivered'), this.conn.raw('COUNT(read_at) as read_count'))) as RecipientCountRow[];
    return new Map(rows.map((r) => [r.message_id, r]));
  }

  async recipients(messageId: string): Promise<MessageRecipientListRow[]> {
    return (await this.conn('message_recipients as r')
      .join('devices as d', 'd.id', 'r.device_id')
      .leftJoin('room_stays as s', 's.id', 'r.stay_id')
      .where('r.message_id', messageId)
      .orderByRaw('r.room_number IS NULL, r.room_number, d.name')
      .select('r.*', 'd.name as device_name', 'd.status as device_status', this.conn.raw('CASE WHEN s.checked_out_at IS NOT NULL THEN 1 ELSE 0 END as checked_out'))) as MessageRecipientListRow[];
  }

  async deviceIds(messageId: string): Promise<string[]> {
    return ((await this.conn('message_recipients').where('message_id', messageId).select('device_id')) as { device_id: string }[]).map((r) => r.device_id);
  }

  /**
   * What a TV shows now: sent, not withdrawn, not expired, and either not tied to a guest or tied
   * to the stay that is still open.
   */
  async forDevice(deviceId: string, now: string): Promise<DeviceMessageRow[]> {
    return (await this.conn('message_recipients as r')
      .join('guest_messages as m', 'm.id', 'r.message_id')
      .leftJoin('room_stays as s', 's.id', 'r.stay_id')
      .where('r.device_id', deviceId)
      .where('m.status', 'sent')
      .where('m.expires_at', '>', now)
      .where((w) => w.whereNull('r.stay_id').orWhereNull('s.checked_out_at'))
      .orderBy('m.sent_at', 'desc')
      .select('m.*', 'r.read_at', 'r.delivered_at')) as DeviceMessageRow[];
  }

  async markDelivered(deviceId: string, messageIds: string[], at: string): Promise<void> {
    if (!messageIds.length) return;
    await this.conn('message_recipients').where('device_id', deviceId).whereIn('message_id', messageIds).whereNull('delivered_at').update({ delivered_at: at });
  }

  /** Returns false when the TV was not a recipient. */
  async markRead(deviceId: string, messageId: string, at: string): Promise<boolean> {
    const row = (await this.conn('message_recipients').where({ device_id: deviceId, message_id: messageId }).first('read_at', 'delivered_at')) as Pick<MessageRecipientRow, 'read_at' | 'delivered_at'> | undefined;
    if (!row) return false;
    if (!row.read_at) await this.conn('message_recipients').where({ device_id: deviceId, message_id: messageId }).update({ read_at: at, delivered_at: row.delivered_at ?? at });
    return true;
  }

  // ---- Audience ----

  /** TVs of a hotel, narrowed to rooms (by id or floor) or to occupied rooms, with the rooms' open stays. */
  async audienceDevices(hotelId: string, filter: { roomIds?: string[]; floors?: string[]; occupiedOnly?: boolean; roomsOnly?: boolean }): Promise<AudienceDeviceRow[]> {
    const q = this.conn('devices as d')
      .leftJoin('rooms as rm', 'rm.id', 'd.room_id')
      .leftJoin('room_stays as s', (j) => j.on('s.room_id', 'rm.id').andOnNull('s.checked_out_at'))
      .where('d.hotel_id', hotelId)
      .select('d.id as device_id', 'rm.id as room_id', 'rm.number as room_number', 's.id as stay_id', 's.guest_name');
    if (filter.roomsOnly) q.whereNotNull('rm.id');
    if (filter.roomIds) q.whereIn('rm.id', filter.roomIds);
    if (filter.floors) q.whereIn('rm.floor', filter.floors);
    if (filter.occupiedOnly) q.whereNotNull('s.id');
    return (await q) as AudienceDeviceRow[];
  }

  /** Rooms of a hotel among the given ids or floors (or occupied), and how many TVs each has. */
  async audienceRooms(hotelId: string, filter: { roomIds?: string[]; floors?: string[]; occupiedOnly?: boolean }): Promise<{ id: string; number: string; device_count: number | string }[]> {
    const q = this.conn('rooms as rm')
      .where('rm.hotel_id', hotelId)
      .select('rm.id', 'rm.number', this.conn.raw('(SELECT COUNT(*) FROM devices d WHERE d.room_id = rm.id) as device_count'));
    if (filter.roomIds) q.whereIn('rm.id', filter.roomIds);
    if (filter.floors) q.whereIn('rm.floor', filter.floors);
    if (filter.occupiedOnly) q.whereExists((s) => s.select(this.conn.raw('1')).from('room_stays as s').whereRaw('s.room_id = rm.id').whereNull('s.checked_out_at'));
    return (await q) as { id: string; number: string; device_count: number | string }[];
  }

  // ---- Templates ----

  private templates() {
    return this.conn('message_templates as t').leftJoin('users as u', 'u.id', 't.updated_by').select('t.*', 'u.email as updated_by_email');
  }

  async listTemplates(): Promise<MessageTemplateListRow[]> {
    return (await this.templates().orderBy('t.name')) as MessageTemplateListRow[];
  }

  async findTemplate(id: string): Promise<MessageTemplateListRow | undefined> {
    return (await this.templates().where('t.id', id).first()) as MessageTemplateListRow | undefined;
  }

  async templateNameTaken(name: string, exceptId?: string): Promise<boolean> {
    const q = this.conn('message_templates').whereRaw('LOWER(name) = ?', [name.toLowerCase()]);
    if (exceptId) q.whereNot('id', exceptId);
    return !!(await q.first('id'));
  }

  async insertTemplate(row: MessageTemplateRow): Promise<void> {
    await this.conn('message_templates').insert(row);
  }

  async updateTemplate(id: string, patch: Partial<MessageTemplateRow>): Promise<void> {
    await this.conn('message_templates').where({ id }).update(patch);
  }

  async deleteTemplate(id: string): Promise<void> {
    await this.conn('message_templates').where({ id }).delete();
  }
}
