import { randomUUID } from 'node:crypto';
import type { BulkRoomStatusRequest, CheckInRequest, Paginated, Room, RoomInput, RoomStay } from '@hle/shared';
import { db } from '../database/knex.js';
import { hotelGuestLanguages, toRoom, toRoomStay, type HotelRow, type RoomRow, type RoomStayRow } from '../models/fleet.model.js';
import { HotelRepository } from '../repositories/hotel.repository.js';
import { RoomRepository, type ROOM_SORT_COLUMNS, type RoomListFilter } from '../repositories/room.repository.js';
import { StayRepository } from '../repositories/stay.repository.js';
import { Errors } from '../utils/errors.js';
import { isUniqueViolation } from '../utils/db-errors.js';
import { localDate, nowIso } from '../utils/time.js';
import { eventBus } from '../realtime/event-bus.js';
import { auditService } from './audit.service.js';
import { assertHotelAccess, type HotelScope } from './hotel-scope.js';
import type { Actor } from './user.service.js';
import { wakeUpService } from './wake-up.service.js';

export class RoomService {
  constructor(
    private readonly rooms = new RoomRepository(),
    private readonly hotels = new HotelRepository(),
  ) {}

  private async hydrate(rows: RoomRow[]): Promise<Room[]> {
    const ids = rows.map((r) => r.id);
    const [counts, stays] = await Promise.all([this.rooms.deviceCounts(ids), new StayRepository().openForRooms(ids)]);
    return rows.map((r) => {
      const stay = stays.get(r.id);
      return toRoom(r, { ...(counts.get(r.id) ?? { deviceCount: 0, onlineDeviceCount: 0 }), currentStay: stay ? toRoomStay(stay) : null });
    });
  }

  private async assertHotel(scope: HotelScope, hotelId: string): Promise<HotelRow> {
    const hotel = await this.hotels.findById(hotelId);
    if (!hotel) throw Errors.notFound('Hotel');
    assertHotelAccess(scope, hotelId);
    return hotel;
  }

  /** The room's TVs must reload: guest name and language are part of their configuration. */
  private notifyRoomTvs(hotelId: string): void {
    eventBus.emit('device.config_changed', { hotelId });
  }

  async checkIn(actor: Actor, hotelId: string, roomId: string, input: CheckInRequest): Promise<Room> {
    const hotel = await this.assertHotel(actor.hotelScope, hotelId);
    const room = await this.load(actor.hotelScope, hotelId, roomId);
    if (room.status === 'out_of_order') throw Errors.conflict(`Room ${room.number} is out of order`);
    const today = localDate(hotel.timezone);
    if (input.departureDate && input.departureDate < today) {
      throw Errors.validation([{ path: 'departureDate', message: `Departure cannot be before today (${today} hotel time)` }]);
    }
    const language = input.language ?? null;
    if (language && !hotelGuestLanguages(hotel).includes(language)) {
      throw Errors.validation([{ path: 'language', message: `The hotel does not offer ${language}. Add it under Guest experience first` }]);
    }
    const now = nowIso();
    const stay: RoomStayRow = {
      id: randomUUID(),
      hotel_id: hotelId,
      room_id: roomId,
      guest_name: input.guestName,
      language,
      arrival_date: today,
      departure_date: input.departureDate ?? null,
      notes: input.notes ?? '',
      checked_in_at: now,
      checked_in_by: actor.ctx.actorId,
      checked_out_at: null,
      checked_out_by: null,
    };
    try {
      await db.transaction(async (trx) => {
        if (await new StayRepository(trx).findOpen(roomId)) throw Errors.conflict(`Room ${room.number} already has a guest checked in`);
        await new StayRepository(trx).insert(stay);
        await new RoomRepository(trx).update(roomId, { occupied: true, updated_at: now });
        await auditService.record(
          actor.ctx,
          { action: 'room.check_in', entityType: 'room', entityId: roomId, metadata: { hotelId, number: room.number, stayId: stay.id, guestName: stay.guest_name, departureDate: stay.departure_date } },
          trx,
        );
      });
    } catch (err) {
      // Two receptionists checking the same room in at once: the partial unique index decides.
      if (isUniqueViolation(err)) throw Errors.conflict(`Room ${room.number} already has a guest checked in`);
      throw err;
    }
    this.notifyRoomTvs(hotelId);
    return this.get(actor.hotelScope, hotelId, roomId);
  }

  async checkOut(actor: Actor, hotelId: string, roomId: string): Promise<Room> {
    const room = await this.load(actor.hotelScope, hotelId, roomId);
    const stay = await new StayRepository().findOpen(roomId);
    if (!stay) throw Errors.conflict(`No guest is checked in to room ${room.number}`);
    const now = nowIso();
    await db.transaction(async (trx) => {
      await new StayRepository(trx).update(stay.id, { checked_out_at: now, checked_out_by: actor.ctx.actorId });
      await new RoomRepository(trx).update(roomId, { occupied: false, updated_at: now });
      await auditService.record(
        actor.ctx,
        { action: 'room.check_out', entityType: 'room', entityId: roomId, metadata: { hotelId, number: room.number, stayId: stay.id, guestName: stay.guest_name } },
        trx,
      );
    });
    // The next guest must not be woken at the last one's time.
    await wakeUpService.clearOnCheckOut(roomId);
    this.notifyRoomTvs(hotelId);
    return this.get(actor.hotelScope, hotelId, roomId);
  }

  async stays(scope: HotelScope, hotelId: string, roomId: string, page: { page: number; pageSize: number }): Promise<Paginated<RoomStay>> {
    await this.load(scope, hotelId, roomId);
    return new StayRepository().listForRoom(roomId, page, async (rows) => rows.map(toRoomStay));
  }

  async bulkStatus(actor: Actor, hotelId: string, input: BulkRoomStatusRequest): Promise<{ updated: number }> {
    await this.assertHotel(actor.hotelScope, hotelId);
    const ids = [...new Set(input.roomIds)];
    const rows = (await db<RoomRow>('rooms').where({ hotel_id: hotelId }).whereIn('id', ids).select('id', 'number', 'status')) as Pick<RoomRow, 'id' | 'number' | 'status'>[];
    if (rows.length !== ids.length) throw Errors.validation([{ path: 'roomIds', message: 'One or more rooms do not belong to this hotel' }]);
    const changed = rows.filter((r) => r.status !== input.status);
    if (!changed.length) return { updated: 0 };
    await db.transaction(async (trx) => {
      await trx('rooms').whereIn('id', changed.map((r) => r.id)).update({ status: input.status, updated_at: nowIso() });
      await auditService.record(
        actor.ctx,
        { action: 'room.bulk_status', entityType: 'hotel', entityId: hotelId, metadata: { status: input.status, rooms: changed.map((r) => r.number) } },
        trx,
      );
    });
    return { updated: changed.length };
  }

  private async load(scope: HotelScope, hotelId: string, roomId: string): Promise<RoomRow> {
    await this.assertHotel(scope, hotelId);
    const row = await this.rooms.findById(roomId);
    if (!row || row.hotel_id !== hotelId) throw Errors.notFound('Room');
    return row;
  }

  async list(scope: HotelScope, hotelId: string, filter: RoomListFilter, page: { page: number; pageSize: number }, sort: keyof typeof ROOM_SORT_COLUMNS, order: 'asc' | 'desc'): Promise<Paginated<Room>> {
    await this.assertHotel(scope, hotelId);
    return this.rooms.list(hotelId, filter, page, sort, order, (rows) => this.hydrate(rows));
  }

  async get(scope: HotelScope, hotelId: string, roomId: string): Promise<Room> {
    return (await this.hydrate([await this.load(scope, hotelId, roomId)]))[0]!;
  }

  async create(actor: Actor, hotelId: string, input: RoomInput): Promise<Room> {
    await this.assertHotel(actor.hotelScope, hotelId);
    if (await this.rooms.findByNumber(hotelId, input.number)) throw Errors.conflict(`Room ${input.number} already exists in this hotel`);
    const now = nowIso();
    const row: RoomRow = {
      id: randomUUID(),
      hotel_id: hotelId,
      number: input.number,
      floor: input.floor ?? '',
      room_type: input.roomType ?? '',
      status: input.status ?? 'available',
      occupied: input.occupied ?? false,
      notes: input.notes ?? '',
      created_at: now,
      updated_at: now,
    };
    await db.transaction(async (trx) => {
      await new RoomRepository(trx).insert(row);
      await auditService.record(actor.ctx, { action: 'room.create', entityType: 'room', entityId: row.id, metadata: { hotelId, number: row.number } }, trx);
    });
    return this.get(actor.hotelScope, hotelId, row.id);
  }

  async update(actor: Actor, hotelId: string, roomId: string, input: Partial<RoomInput>): Promise<Room> {
    const existing = await this.load(actor.hotelScope, hotelId, roomId);
    if (input.occupied === false && Boolean(existing.occupied) && (await new StayRepository().findOpen(roomId))) {
      throw Errors.conflict('A guest is checked in to this room. Check the guest out instead');
    }
    if (input.number && input.number !== existing.number && (await this.rooms.findByNumber(hotelId, input.number))) {
      throw Errors.conflict(`Room ${input.number} already exists in this hotel`);
    }
    const mapping: [keyof RoomInput, keyof RoomRow][] = [['number', 'number'], ['floor', 'floor'], ['roomType', 'room_type'], ['status', 'status'], ['occupied', 'occupied'], ['notes', 'notes']];
    const patch: Record<string, unknown> = {};
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    for (const [key, column] of mapping) {
      const value = input[key];
      const current = column === 'occupied' ? Boolean(existing.occupied) : existing[column];
      if (value !== undefined && value !== current) {
        patch[column] = value;
        changes[key] = { from: current, to: value };
      }
    }
    if (!Object.keys(changes).length) return this.get(actor.hotelScope, hotelId, roomId);
    await db.transaction(async (trx) => {
      await new RoomRepository(trx).update(roomId, { ...(patch as Partial<RoomRow>), updated_at: nowIso() });
      await auditService.record(actor.ctx, { action: 'room.update', entityType: 'room', entityId: roomId, metadata: { hotelId, number: existing.number, changes } }, trx);
    });
    if (changes.number || changes.floor) eventBus.emit('device.config_changed', { hotelId });
    return this.get(actor.hotelScope, hotelId, roomId);
  }

  async delete(actor: Actor, hotelId: string, roomId: string): Promise<void> {
    const existing = await this.load(actor.hotelScope, hotelId, roomId);
    await db.transaction(async (trx) => {
      await new RoomRepository(trx).delete(roomId);
      await auditService.record(actor.ctx, { action: 'room.delete', entityType: 'room', entityId: roomId, metadata: { hotelId, number: existing.number } }, trx);
    });
    eventBus.emit('device.config_changed', { hotelId });
  }
}

export const roomService = new RoomService();
