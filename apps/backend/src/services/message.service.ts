import { randomUUID } from 'node:crypto';
import {
  MESSAGE_SCHEDULE_MAX_DAYS,
  messageStatus,
  renderMessage,
  type DeviceMessage,
  type GuestMessage,
  type MessageAudience,
  type MessageContent,
  type MessageInput,
  type MessageKind,
  type MessageListParams,
  type MessageRecipient,
  type MessageTemplate,
  type MessageTemplateInput,
  type MessageText,
  type Paginated,
} from '@hle/shared';
import { db } from '../database/knex.js';
import { logger } from '../config/logger.js';
import { eventBus } from '../realtime/event-bus.js';
import { HotelRepository } from '../repositories/hotel.repository.js';
import {
  MessageRepository,
  type GuestMessageListRow,
  type GuestMessageRow,
  type MessageTemplateListRow,
  type RecipientCountRow,
} from '../repositories/message.repository.js';
import { isUniqueViolation } from '../utils/db-errors.js';
import { Errors } from '../utils/errors.js';
import type { PageRequest } from '../utils/pagination.js';
import { nowIso, parseJson, toIso, toIsoRequired } from '../utils/time.js';
import { auditService } from './audit.service.js';
import { canAccessHotel, type HotelScope } from './hotel-scope.js';
import type { Actor } from './user.service.js';

const kindOf = (k: string): MessageKind => (k === 'emergency' ? 'emergency' : 'message');
const audienceOf = (a: string): MessageAudience => (a === 'occupied' || a === 'floors' || a === 'rooms' ? a : 'all');

/** "Rooms 101, 102 and 3 more". */
function listLabel(one: string, many: string, values: string[]): string {
  const shown = values.slice(0, 5).join(', ');
  const more = values.length > 5 ? ` and ${values.length - 5} more` : '';
  return `${values.length === 1 ? one : many} ${shown}${more}`;
}

const NO_TVS: Record<MessageAudience, string> = {
  all: 'This hotel has no TVs yet',
  occupied: 'No occupied room has a TV',
  floors: 'No room on these floors has a TV',
  rooms: 'None of these rooms has a TV',
};

const byNumber = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

function content(r: { kind: string; title: string; body: string; translations: string }): MessageContent {
  return { kind: kindOf(r.kind), title: r.title, body: r.body, translations: parseJson<Record<string, MessageText>>(r.translations) ?? {} };
}

function toMessage(r: GuestMessageListRow, counts: RecipientCountRow | undefined, now: Date): GuestMessage {
  const expiresAt = toIsoRequired(r.expires_at);
  return {
    id: r.id,
    ...content(r),
    hotelId: r.hotel_id,
    hotelName: r.hotel_name,
    audience: audienceOf(r.audience),
    roomIds: parseJson<string[]>(r.room_ids) ?? [],
    floors: parseJson<string[]>(r.floors) ?? [],
    audienceLabel: r.audience_label,
    status: messageStatus({ status: r.status, expiresAt }, now),
    sendAt: toIso(r.send_at),
    sentAt: toIso(r.sent_at),
    expiresAt,
    withdrawnAt: toIso(r.withdrawn_at),
    withdrawnBy: r.withdrawn_by_email,
    createdBy: r.created_by_email,
    createdAt: toIsoRequired(r.created_at),
    counts: {
      tvs: Number(counts?.tvs ?? 0),
      delivered: Number(counts?.delivered ?? 0),
      read: Number(counts?.read_count ?? 0),
      roomsWithoutTv: Number(r.rooms_without_tv),
    },
  };
}

function toTemplate(r: MessageTemplateListRow): MessageTemplate {
  return { id: r.id, name: r.name, ...content(r), updatedBy: r.updated_by_email, updatedAt: toIsoRequired(r.updated_at) };
}

export class MessageService {
  constructor(private readonly repo = new MessageRepository()) {}

  // ---- Messages ----

  async list(scope: HotelScope, filter: Omit<MessageListParams, 'page' | 'pageSize'>, page: PageRequest): Promise<Paginated<GuestMessage>> {
    const now = new Date();
    return this.repo.list(scope, filter, page, now.toISOString(), async (rows) => {
      const counts = await this.repo.counts(rows.map((r) => r.id));
      return rows.map((r) => toMessage(r, counts.get(r.id), now));
    });
  }

  async get(scope: HotelScope, id: string): Promise<GuestMessage> {
    const row = await this.repo.find(scope, id);
    if (!row) throw Errors.notFound('Message');
    return toMessage(row, (await this.repo.counts([id])).get(id), new Date());
  }

  async recipients(scope: HotelScope, id: string): Promise<MessageRecipient[]> {
    await this.get(scope, id);
    return (await this.repo.recipients(id)).map((r) => ({
      deviceId: r.device_id,
      deviceName: r.device_name,
      deviceStatus: r.device_status,
      roomNumber: r.room_number,
      guestName: r.guest_name,
      deliveredAt: toIso(r.delivered_at),
      readAt: toIso(r.read_at),
      checkedOut: Boolean(Number(r.checked_out)),
    }));
  }

  /** Checks the target and works out its label, before anything is stored. */
  private async checkInput(actor: Actor, input: MessageInput): Promise<{ label: string; roomIds: string[]; floors: string[] }> {
    if (!canAccessHotel(actor.hotelScope, input.hotelId)) throw Errors.validation([{ path: 'hotelId', message: 'Choose one of your hotels' }]);
    const hotel = await new HotelRepository().findById(input.hotelId);
    if (!hotel) throw Errors.validation([{ path: 'hotelId', message: 'Choose one of your hotels' }]);
    if (input.kind === 'emergency') {
      if (!actor.permissions.has('messages.emergency')) throw Errors.forbidden('Sending emergency broadcasts needs the messages.emergency permission');
      if (input.audience !== 'all') throw Errors.validation([{ path: 'audience', message: 'Emergency broadcasts go to every TV of the hotel' }]);
    }
    if (input.sendAt) {
      const at = Date.parse(input.sendAt);
      if (at < Date.now() - 60_000) throw Errors.validation([{ path: 'sendAt', message: 'Choose a time in the future, or send now' }]);
      if (at > Date.now() + MESSAGE_SCHEDULE_MAX_DAYS * 86_400_000) throw Errors.validation([{ path: 'sendAt', message: `Schedule at most ${MESSAGE_SCHEDULE_MAX_DAYS} days ahead` }]);
    }
    if (input.audience === 'rooms') {
      const ids = [...new Set(input.roomIds)];
      if (!ids.length) throw Errors.validation([{ path: 'roomIds', message: 'Choose at least one room' }]);
      const rooms = await this.repo.audienceRooms(input.hotelId, { roomIds: ids });
      if (rooms.length !== ids.length) throw Errors.validation([{ path: 'roomIds', message: 'One or more rooms are not in this hotel' }]);
      return { label: listLabel('Room', 'Rooms', rooms.map((r) => r.number).sort(byNumber)), roomIds: ids, floors: [] };
    }
    if (input.audience === 'floors') {
      const floors = [...new Set(input.floors.map((f) => f.trim()).filter(Boolean))];
      if (!floors.length) throw Errors.validation([{ path: 'floors', message: 'Choose at least one floor' }]);
      return { label: listLabel('Floor', 'Floors', floors.sort(byNumber)), roomIds: [], floors };
    }
    return { label: input.audience === 'occupied' ? 'Occupied rooms' : 'All TVs', roomIds: [], floors: [] };
  }

  async create(actor: Actor, input: MessageInput): Promise<GuestMessage> {
    const { label, roomIds, floors } = await this.checkInput(actor, input);
    const id = randomUUID();
    const now = nowIso();
    const scheduled = !!input.sendAt && Date.parse(input.sendAt) > Date.now();
    const start = scheduled ? Date.parse(input.sendAt!) : Date.now();
    const row: GuestMessageRow = {
      id,
      hotel_id: input.hotelId,
      kind: input.kind,
      title: input.title,
      body: input.body,
      translations: JSON.stringify(input.translations),
      audience: input.audience,
      room_ids: JSON.stringify(roomIds),
      floors: JSON.stringify(floors),
      audience_label: label,
      status: scheduled ? 'scheduled' : 'sent',
      send_at: scheduled ? new Date(start).toISOString() : null,
      sent_at: scheduled ? null : now,
      expires_at: new Date(start + input.expiresInMinutes * 60_000).toISOString(),
      rooms_without_tv: 0,
      withdrawn_at: null,
      withdrawn_by: null,
      created_by: actor.ctx.actorId,
      created_at: now,
    };
    let tvs = 0;
    await db.transaction(async (trx) => {
      const repo = this.repo.withTransaction(trx);
      await repo.insert(row);
      if (!scheduled) {
        tvs = await this.addRecipients(repo, row);
        if (!tvs) throw Errors.validation([{ path: 'audience', message: NO_TVS[input.audience] }]);
      }
      await auditService.record(
        actor.ctx,
        { action: scheduled ? 'message.schedule' : 'message.send', entityType: 'guest_message', entityId: id, metadata: { kind: input.kind, title: input.title, hotelId: input.hotelId, audience: label, sendAt: row.send_at, tvs: scheduled ? undefined : tvs } },
        trx,
      );
    });
    if (!scheduled) await this.notify(row);
    return this.get(actor.hotelScope, id);
  }

  /**
   * Stores who gets the message: TVs of the audience, with their room and, for messages to rooms,
   * the guest staying there, so the message leaves the TV when that guest checks out.
   */
  private async addRecipients(repo: MessageRepository, m: GuestMessageRow): Promise<number> {
    const audience = audienceOf(m.audience);
    const roomIds = audience === 'rooms' ? (parseJson<string[]>(m.room_ids) ?? []) : undefined;
    const floors = audience === 'floors' ? (parseJson<string[]>(m.floors) ?? []) : undefined;
    const occupiedOnly = audience === 'occupied';
    const devices = await repo.audienceDevices(m.hotel_id, { roomIds, floors, occupiedOnly, roomsOnly: audience !== 'all' });
    const personal = audience === 'rooms' || audience === 'occupied';
    await repo.insertRecipients(devices.map((d) => ({
      message_id: m.id,
      device_id: d.device_id,
      room_id: d.room_id,
      room_number: d.room_number,
      stay_id: personal ? d.stay_id : null,
      guest_name: d.guest_name,
      delivered_at: null,
      read_at: null,
    })));
    if (audience !== 'all') {
      const rooms = await repo.audienceRooms(m.hotel_id, { roomIds, floors, occupiedOnly });
      const without = rooms.filter((r) => Number(r.device_count) === 0).length;
      if (without) await repo.update(m.id, { rooms_without_tv: without });
    }
    return devices.length;
  }

  private async notify(m: Pick<GuestMessageRow, 'id' | 'hotel_id' | 'audience'>): Promise<void> {
    if (audienceOf(m.audience) === 'all') {
      eventBus.emit('device.config_changed', { hotelId: m.hotel_id });
      return;
    }
    for (const deviceId of await this.repo.deviceIds(m.id)) eventBus.emit('device.config_changed', { deviceId });
  }

  async withdraw(actor: Actor, id: string): Promise<GuestMessage> {
    const current = await this.get(actor.hotelScope, id);
    if (current.status === 'withdrawn') throw Errors.conflict('The message was already withdrawn');
    if (current.status === 'expired') throw Errors.conflict('The message has expired and is no longer on TVs');
    if (current.kind === 'emergency' && !actor.permissions.has('messages.emergency')) throw Errors.forbidden('Ending an emergency broadcast needs the messages.emergency permission');
    await db.transaction(async (trx) => {
      await this.repo.withTransaction(trx).update(id, { status: 'withdrawn', withdrawn_at: nowIso(), withdrawn_by: actor.ctx.actorId });
      await auditService.record(actor.ctx, { action: 'message.withdraw', entityType: 'guest_message', entityId: id, metadata: { kind: current.kind, title: current.title, was: current.status } }, trx);
    });
    if (current.status === 'sent') await this.notify({ id, hotel_id: current.hotelId, audience: current.audience });
    return this.get(actor.hotelScope, id);
  }

  /** Sends scheduled messages whose time has come; run by the fleet job. */
  async sendDue(): Promise<number> {
    let sent = 0;
    for (const m of await this.repo.dueScheduled(nowIso())) {
      try {
        const claimed = await db.transaction(async (trx) => {
          const repo = this.repo.withTransaction(trx);
          if (!(await repo.claimScheduled(m.id, nowIso()))) return false;
          await this.addRecipients(repo, m);
          return true;
        });
        if (claimed) {
          sent++;
          await this.notify(m);
        }
      } catch (err) {
        logger.error({ err, messageId: m.id }, 'Sending a scheduled message failed');
      }
    }
    return sent;
  }

  // ---- TVs ----

  /** The messages a TV shows now, in its guest's language; fetching them marks them delivered. */
  async forDevice(
    deviceId: string,
    context: { guestName: string | null; guestLanguage: string | null; roomNumber: string | null; defaultLanguage: string | null },
  ): Promise<DeviceMessage[]> {
    const now = nowIso();
    const rows = await this.repo.forDevice(deviceId, now);
    await this.repo.markDelivered(deviceId, rows.filter((r) => !r.delivered_at).map((r) => r.id), now);
    return rows.map((r) => ({
      id: r.id,
      kind: kindOf(r.kind),
      ...renderMessage(content(r), [context.guestLanguage, context.defaultLanguage], { guest: context.guestName, room: context.roomNumber }),
      sentAt: toIsoRequired(r.sent_at ?? r.created_at),
      expiresAt: toIsoRequired(r.expires_at),
      read: !!r.read_at,
    }));
  }

  async markRead(deviceId: string, messageId: string): Promise<void> {
    if (!(await this.repo.markRead(deviceId, messageId, nowIso()))) throw Errors.notFound('Message');
  }

  // ---- Templates ----

  async listTemplates(): Promise<MessageTemplate[]> {
    return (await this.repo.listTemplates()).map(toTemplate);
  }

  private async getTemplate(id: string): Promise<MessageTemplate> {
    const row = await this.repo.findTemplate(id);
    if (!row) throw Errors.notFound('Template');
    return toTemplate(row);
  }

  private async saveTemplate(name: string, exceptId: string | undefined, write: () => Promise<void>): Promise<void> {
    const taken = () => Errors.conflict(`A template named ${name} already exists`);
    if (await this.repo.templateNameTaken(name, exceptId)) throw taken();
    try {
      await write();
    } catch (err) {
      if (isUniqueViolation(err)) throw taken();
      throw err;
    }
  }

  async createTemplate(actor: Actor, input: MessageTemplateInput): Promise<MessageTemplate> {
    if (input.kind === 'emergency' && !actor.permissions.has('messages.emergency')) throw Errors.forbidden('Emergency templates need the messages.emergency permission');
    const id = randomUUID();
    const now = nowIso();
    await this.saveTemplate(input.name, undefined, () =>
      db.transaction(async (trx) => {
        await this.repo.withTransaction(trx).insertTemplate({
          id, name: input.name, kind: input.kind, title: input.title, body: input.body, translations: JSON.stringify(input.translations),
          updated_by: actor.ctx.actorId, created_at: now, updated_at: now,
        });
        await auditService.record(actor.ctx, { action: 'message_template.create', entityType: 'message_template', entityId: id, metadata: { name: input.name, kind: input.kind } }, trx);
      }),
    );
    return this.getTemplate(id);
  }

  async updateTemplate(actor: Actor, id: string, input: MessageTemplateInput): Promise<MessageTemplate> {
    const existing = await this.getTemplate(id);
    if ((input.kind === 'emergency' || existing.kind === 'emergency') && !actor.permissions.has('messages.emergency')) {
      throw Errors.forbidden('Emergency templates need the messages.emergency permission');
    }
    await this.saveTemplate(input.name, id, () =>
      db.transaction(async (trx) => {
        await this.repo.withTransaction(trx).updateTemplate(id, {
          name: input.name, kind: input.kind, title: input.title, body: input.body, translations: JSON.stringify(input.translations),
          updated_by: actor.ctx.actorId, updated_at: nowIso(),
        });
        await auditService.record(actor.ctx, { action: 'message_template.update', entityType: 'message_template', entityId: id, metadata: { name: input.name, kind: input.kind } }, trx);
      }),
    );
    return this.getTemplate(id);
  }

  async deleteTemplate(actor: Actor, id: string): Promise<void> {
    const existing = await this.getTemplate(id);
    if (existing.kind === 'emergency' && !actor.permissions.has('messages.emergency')) throw Errors.forbidden('Emergency templates need the messages.emergency permission');
    await db.transaction(async (trx) => {
      await this.repo.withTransaction(trx).deleteTemplate(id);
      await auditService.record(actor.ctx, { action: 'message_template.delete', entityType: 'message_template', entityId: id, metadata: { name: existing.name } }, trx);
    });
  }
}

export const messageService = new MessageService();
