import { randomUUID } from 'node:crypto';
import type { Hotel, HotelInput, Paginated } from '@hle/shared';
import { db } from '../database/knex.js';
import { toHotel, type HotelRow } from '../models/fleet.model.js';
import { HotelRepository, type HOTEL_SORT_COLUMNS, type HotelListFilter } from '../repositories/hotel.repository.js';
import { Errors } from '../utils/errors.js';
import { nowIso } from '../utils/time.js';
import { auditService } from './audit.service.js';
import { assertHotelAccess, type HotelScope } from './hotel-scope.js';
import type { Actor } from './user.service.js';

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export class HotelService {
  constructor(private readonly hotels = new HotelRepository()) {}

  private async hydrate(rows: HotelRow[]): Promise<Hotel[]> {
    const counts = await this.hotels.counts(rows.map((r) => r.id));
    return rows.map((r) => toHotel(r, counts.get(r.id)!));
  }

  list(scope: HotelScope, filter: HotelListFilter, page: { page: number; pageSize: number }, sort: keyof typeof HOTEL_SORT_COLUMNS, order: 'asc' | 'desc'): Promise<Paginated<Hotel>> {
    return this.hotels.list(scope, filter, page, sort, order, (rows) => this.hydrate(rows));
  }

  async get(scope: HotelScope, id: string): Promise<Hotel> {
    const row = await this.hotels.findById(id);
    if (!row) throw Errors.notFound('Hotel');
    assertHotelAccess(scope, row.id);
    return (await this.hydrate([row]))[0]!;
  }

  private assertTimezone(tz: string | undefined): void {
    if (tz !== undefined && !isValidTimezone(tz)) throw Errors.validation([{ path: 'timezone', message: `Unknown IANA time zone "${tz}"` }]);
  }

  async create(actor: Actor, input: HotelInput): Promise<Hotel> {
    if (!actor.hotelScope.all) throw Errors.forbidden('Only users with access to all hotels can create hotels');
    this.assertTimezone(input.timezone);
    if (await this.hotels.findByCode(input.code)) throw Errors.conflict('A hotel with this code already exists');
    const now = nowIso();
    const row: HotelRow = {
      id: randomUUID(),
      code: input.code,
      name: input.name,
      timezone: input.timezone,
      address_line: input.addressLine ?? '',
      city: input.city ?? '',
      country: input.country ?? null,
      phone: input.phone ?? '',
      email: input.email ?? '',
      default_language: input.defaultLanguage ?? 'en',
      status: input.status ?? 'active',
      notes: input.notes ?? '',
      created_at: now,
      updated_at: now,
    };
    await db.transaction(async (trx) => {
      await new HotelRepository(trx).insert(row);
      await auditService.record(actor.ctx, { action: 'hotel.create', entityType: 'hotel', entityId: row.id, metadata: { code: row.code, name: row.name } }, trx);
    });
    return this.get(actor.hotelScope, row.id);
  }

  async update(actor: Actor, id: string, input: Partial<HotelInput>): Promise<Hotel> {
    const existing = await this.hotels.findById(id);
    if (!existing) throw Errors.notFound('Hotel');
    assertHotelAccess(actor.hotelScope, id);
    this.assertTimezone(input.timezone);
    if (input.code && input.code.toLowerCase() !== existing.code.toLowerCase()) {
      const other = await this.hotels.findByCode(input.code);
      if (other && other.id !== id) throw Errors.conflict('A hotel with this code already exists');
    }
    const mapping: [keyof HotelInput, keyof HotelRow][] = [
      ['code', 'code'], ['name', 'name'], ['timezone', 'timezone'], ['addressLine', 'address_line'], ['city', 'city'], ['country', 'country'],
      ['phone', 'phone'], ['email', 'email'], ['defaultLanguage', 'default_language'], ['status', 'status'], ['notes', 'notes'],
    ];
    const patch: Record<string, unknown> = {};
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    for (const [key, column] of mapping) {
      const value = input[key];
      if (value !== undefined && value !== existing[column]) {
        patch[column] = value;
        changes[key] = { from: existing[column], to: value };
      }
    }
    if (!Object.keys(changes).length) return this.get(actor.hotelScope, id);
    await db.transaction(async (trx) => {
      await new HotelRepository(trx).update(id, { ...(patch as Partial<HotelRow>), updated_at: nowIso() });
      await auditService.record(actor.ctx, { action: 'hotel.update', entityType: 'hotel', entityId: id, metadata: { changes } }, trx);
    });
    return this.get(actor.hotelScope, id);
  }

  async delete(actor: Actor, id: string): Promise<void> {
    const existing = await this.hotels.findById(id);
    if (!existing) throw Errors.notFound('Hotel');
    assertHotelAccess(actor.hotelScope, id);
    const counts = (await this.hotels.counts([id])).get(id)!;
    if (counts.deviceCount > 0) throw Errors.conflict(`This hotel still has ${counts.deviceCount} TV(s). Remove or move them first.`, counts);
    await db.transaction(async (trx) => {
      await new HotelRepository(trx).delete(id);
      await auditService.record(actor.ctx, { action: 'hotel.delete', entityType: 'hotel', entityId: id, metadata: { code: existing.code, name: existing.name, rooms: counts.roomCount } }, trx);
    });
  }
}

export const hotelService = new HotelService();
