import { randomUUID } from 'node:crypto';
import type { Paginated, Room, RoomInput } from '@hle/shared';
import { db } from '../database/knex.js';
import { toRoom, type RoomRow } from '../models/fleet.model.js';
import { HotelRepository } from '../repositories/hotel.repository.js';
import { RoomRepository, type ROOM_SORT_COLUMNS, type RoomListFilter } from '../repositories/room.repository.js';
import { Errors } from '../utils/errors.js';
import { nowIso } from '../utils/time.js';
import { eventBus } from '../realtime/event-bus.js';
import { auditService } from './audit.service.js';
import { assertHotelAccess, type HotelScope } from './hotel-scope.js';
import type { Actor } from './user.service.js';

export class RoomService {
  constructor(
    private readonly rooms = new RoomRepository(),
    private readonly hotels = new HotelRepository(),
  ) {}

  private async hydrate(rows: RoomRow[]): Promise<Room[]> {
    const counts = await this.rooms.deviceCounts(rows.map((r) => r.id));
    return rows.map((r) => toRoom(r, counts.get(r.id) ?? 0));
  }

  private async assertHotel(scope: HotelScope, hotelId: string): Promise<void> {
    if (!(await this.hotels.findById(hotelId))) throw Errors.notFound('Hotel');
    assertHotelAccess(scope, hotelId);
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
