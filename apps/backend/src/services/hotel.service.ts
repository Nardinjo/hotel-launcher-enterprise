import { randomUUID } from 'node:crypto';
import type { Hotel, HotelInput, Paginated } from '@hle/shared';
import { db } from '../database/knex.js';
import { toHotel, type HotelRow } from '../models/fleet.model.js';
import { HotelRepository, type HOTEL_SORT_COLUMNS, type HotelListFilter } from '../repositories/hotel.repository.js';
import { Errors } from '../utils/errors.js';
import { nowIso } from '../utils/time.js';
import { eventBus } from '../realtime/event-bus.js';
import { auditService } from './audit.service.js';
import { HotelAssignment } from './hotel-assignment.js';
import { mediaService } from './media.service.js';
import { assertHotelAccess, type HotelScope } from './hotel-scope.js';
import type { Actor } from './user.service.js';
import { secretBox } from '../security/secret-box.js';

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
    const themes = await HotelAssignment.names('themes', rows.map((r) => r.theme_id));
    const lineups = await HotelAssignment.names('channel_lineups', rows.map((r) => r.lineup_id));
    return rows.map((r) => toHotel(r, counts.get(r.id)!, { theme: themes.get(r.theme_id ?? ''), lineup: lineups.get(r.lineup_id ?? '') }));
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

  /**
   * Resolves the guest language settings that result from applying `input` to `current`: the default
   * language is always offered, and welcome messages only exist for offered languages.
   */
  private resolveLanguages(
    current: { defaultLanguage: string; guestLanguages: string[]; welcomeMessages: Record<string, string> },
    input: Partial<HotelInput>,
  ): { defaultLanguage: string; guestLanguages: string[]; welcomeMessages: Record<string, string> } {
    const defaultLanguage = input.defaultLanguage ?? current.defaultLanguage;
    const requested = input.guestLanguages ?? current.guestLanguages;
    const guestLanguages = [defaultLanguage, ...requested.filter((l) => l !== defaultLanguage)].filter((l, i, a) => a.indexOf(l) === i);
    const messages = input.welcomeMessages ?? current.welcomeMessages;
    const stray = Object.keys(messages).filter((l) => !guestLanguages.includes(l));
    if (input.welcomeMessages && stray.length) {
      throw Errors.validation([{ path: 'welcomeMessages', message: `Welcome messages for languages that are not offered: ${stray.join(', ')}` }]);
    }
    const welcomeMessages = Object.fromEntries(Object.entries(messages).filter(([l, text]) => guestLanguages.includes(l) && text.trim() !== ''));
    return { defaultLanguage, guestLanguages, welcomeMessages };
  }

  /** Tells the hotel's TVs to reload their configuration. */
  private notifyTvs(hotelId: string): void {
    eventBus.emit('device.config_changed', { hotelId });
  }

  async create(actor: Actor, input: HotelInput): Promise<Hotel> {
    if (!actor.hotelScope.all) throw Errors.forbidden('Only users with access to all hotels can create hotels');
    this.assertTimezone(input.timezone);
    if (await this.hotels.findByCode(input.code)) throw Errors.conflict('A hotel with this code already exists');
    const languages = this.resolveLanguages({ defaultLanguage: 'en', guestLanguages: [], welcomeMessages: {} }, input);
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
      default_language: languages.defaultLanguage,
      status: input.status ?? 'active',
      notes: input.notes ?? '',
      guest_languages: languages.guestLanguages,
      welcome_messages: languages.welcomeMessages,
      check_in_time: input.checkInTime ?? '14:00',
      check_out_time: input.checkOutTime ?? '12:00',
      wifi_ssid: input.wifiSsid ?? '',
      wifi_password: secretBox.seal(input.wifiPassword ?? ''),
      logo_file: null,
      accent_color: input.accentColor ?? '#2563EB',
      theme_id: null,
      lineup_id: null,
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
    const before = toHotel(existing, { roomCount: 0, deviceCount: 0, onlineCount: 0 });
    const languages = this.resolveLanguages(before, input);
    const next: Partial<HotelInput> = { ...input, ...languages };
    const mapping: [keyof HotelInput, keyof HotelRow][] = [
      ['code', 'code'], ['name', 'name'], ['timezone', 'timezone'], ['addressLine', 'address_line'], ['city', 'city'], ['country', 'country'],
      ['phone', 'phone'], ['email', 'email'], ['defaultLanguage', 'default_language'], ['status', 'status'], ['notes', 'notes'],
      ['guestLanguages', 'guest_languages'], ['welcomeMessages', 'welcome_messages'], ['checkInTime', 'check_in_time'],
      ['checkOutTime', 'check_out_time'], ['wifiSsid', 'wifi_ssid'], ['wifiPassword', 'wifi_password'], ['accentColor', 'accent_color'],
    ];
    const patch: Record<string, unknown> = {};
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    for (const [key, column] of mapping) {
      const value = next[key];
      const from = before[key as keyof Hotel];
      if (value !== undefined && JSON.stringify(value) !== JSON.stringify(from)) {
        patch[column] = column === 'wifi_password' ? secretBox.seal(value as string) : value;
        // Guest Wi-Fi passwords are shown on TVs, but there is no reason to copy them into the audit trail.
        changes[key] = key === 'wifiPassword' ? { from: '(hidden)', to: '(hidden)' } : { from, to: value };
      }
    }
    if (!Object.keys(changes).length) return this.get(actor.hotelScope, id);
    await db.transaction(async (trx) => {
      await new HotelRepository(trx).update(id, { ...(patch as Partial<HotelRow>), updated_at: nowIso() });
      await auditService.record(actor.ctx, { action: 'hotel.update', entityType: 'hotel', entityId: id, metadata: { changes } }, trx);
    });
    this.notifyTvs(id);
    return this.get(actor.hotelScope, id);
  }

  async setLogo(actor: Actor, id: string, file: Buffer): Promise<Hotel> {
    const existing = await this.hotels.findById(id);
    if (!existing) throw Errors.notFound('Hotel');
    assertHotelAccess(actor.hotelScope, id);
    const logoFile = await mediaService.saveHotelLogo(id, file);
    if (logoFile !== existing.logo_file) {
      await db.transaction(async (trx) => {
        await new HotelRepository(trx).update(id, { logo_file: logoFile, updated_at: nowIso() });
        await auditService.record(actor.ctx, { action: 'hotel.logo_update', entityType: 'hotel', entityId: id, metadata: { file: logoFile, bytes: file.length } }, trx);
      });
      await mediaService.removeHotelFile(id, existing.logo_file);
      this.notifyTvs(id);
    }
    return this.get(actor.hotelScope, id);
  }

  async removeLogo(actor: Actor, id: string): Promise<Hotel> {
    const existing = await this.hotels.findById(id);
    if (!existing) throw Errors.notFound('Hotel');
    assertHotelAccess(actor.hotelScope, id);
    if (existing.logo_file) {
      await db.transaction(async (trx) => {
        await new HotelRepository(trx).update(id, { logo_file: null, updated_at: nowIso() });
        await auditService.record(actor.ctx, { action: 'hotel.logo_remove', entityType: 'hotel', entityId: id }, trx);
      });
      await mediaService.removeHotelFile(id, existing.logo_file);
      this.notifyTvs(id);
    }
    return this.get(actor.hotelScope, id);
  }

  /**
   * Deletes a hotel. A hotel with TVs is only deleted with `removeTvs` (and `devices.delete`): its
   * TVs are removed with it, so their credentials stop working and any that are still on ask to be
   * added again.
   */
  async delete(actor: Actor, id: string, options: { removeTvs?: boolean } = {}): Promise<void> {
    const existing = await this.hotels.findById(id);
    if (!existing) throw Errors.notFound('Hotel');
    assertHotelAccess(actor.hotelScope, id);
    const counts = (await this.hotels.counts([id])).get(id)!;
    if (counts.deviceCount > 0 && !options.removeTvs) throw Errors.conflict(`This hotel still has ${counts.deviceCount} TV(s). Remove or move them first.`, counts);
    if (counts.deviceCount > 0 && !actor.permissions.has('devices.delete')) throw Errors.forbidden('Removing the hotel\'s TVs needs the devices.delete permission');
    const tvs = (await db('devices').where({ hotel_id: id }).select('id', 'name', 'hardware_id')) as { id: string; name: string; hardware_id: string }[];
    await db.transaction(async (trx) => {
      if (tvs.length) await trx('devices').whereIn('id', tvs.map((t) => t.id)).delete();
      await new HotelRepository(trx).delete(id);
      await auditService.record(
        actor.ctx,
        {
          action: 'hotel.delete',
          entityType: 'hotel',
          entityId: id,
          metadata: { code: existing.code, name: existing.name, rooms: counts.roomCount, removedTvs: tvs.map((t) => ({ id: t.id, name: t.name, hardwareId: t.hardware_id })) },
        },
        trx,
      );
    });
    for (const tv of tvs) {
      eventBus.emit('device.revoked', { deviceId: tv.id });
      eventBus.emit('device.offline', { deviceId: tv.id, hotelId: id });
    }
    await mediaService.removeHotelDir(id);
  }
}

export const hotelService = new HotelService();
