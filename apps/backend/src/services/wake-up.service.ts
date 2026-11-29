import { randomUUID } from 'node:crypto';
import { addDays, nextAlarmDate, type DeviceWakeUpAlarm, type WakeUpAlarm, type WakeUpAlarmInput } from '@hle/shared';
import { db } from '../database/knex.js';
import type { DeviceRow, HotelRow } from '../models/fleet.model.js';
import { eventBus } from '../realtime/event-bus.js';
import { HotelRepository } from '../repositories/hotel.repository.js';
import { RoomRepository } from '../repositories/room.repository.js';
import { WakeUpAlarmRepository, type WakeUpAlarmListRow, type WakeUpAlarmRow } from '../repositories/wake-up-alarm.repository.js';
import { WelcomeRepository } from '../repositories/welcome.repository.js';
import { Errors } from '../utils/errors.js';
import { localNow, zonedInstant } from '../utils/local-clock.js';
import { nowIso, toIso, toIsoRequired } from '../utils/time.js';
import { auditService } from './audit.service.js';
import { assertHotelAccess, type HotelScope } from './hotel-scope.js';
import type { Actor } from './user.service.js';
import { readWelcomeSettings } from './welcome.service.js';

/** A one-time alarm this long past its time is over: the TV rang it, or was off and missed it. */
export const ALARM_EXPIRY_MS = 2 * 3_600_000;

const toAlarm = (r: WakeUpAlarmListRow): WakeUpAlarm => ({
  id: r.id,
  hotelId: r.hotel_id,
  roomId: r.room_id,
  roomNumber: r.room_number,
  guestName: r.guest_name ?? null,
  time: r.time,
  date: r.next_date,
  repeatDaily: Boolean(r.repeat_daily),
  setBy: r.set_by,
  setByEmail: r.set_by_email ?? null,
  lastRangAt: toIso(r.last_rang_at),
  updatedAt: toIsoRequired(r.updated_at),
});

/**
 * Wake-up alarms, one per room. Guests set them on the TV and staff in the web admin; every TV in
 * the room rings. Alarms go when the guest checks out.
 */
export class WakeUpService {
  constructor(private readonly repo = new WakeUpAlarmRepository()) {}

  /**
   * Brings an alarm up to date: a daily alarm whose time passed moves on to its next day, and a
   * one-time alarm long past is removed. Returns null when it is gone.
   */
  private async current<T extends WakeUpAlarmRow>(row: T | undefined, timeZone: string, now = new Date()): Promise<T | null> {
    if (!row) return null;
    if (now.getTime() - zonedInstant(timeZone, row.next_date, row.time) < ALARM_EXPIRY_MS) return row;
    if (!row.repeat_daily) {
      await this.repo.deleteById(row.id);
      return null;
    }
    const next = nextAlarmDate(row.time, localNow(timeZone, now));
    await this.repo.update(row.id, { next_date: next });
    return { ...row, next_date: next };
  }

  private async hotel(scope: HotelScope, hotelId: string): Promise<HotelRow> {
    assertHotelAccess(scope, hotelId, 'Hotel');
    const hotel = await new HotelRepository().findById(hotelId);
    if (!hotel) throw Errors.notFound('Hotel');
    return hotel;
  }

  private async room(hotelId: string, roomId: string) {
    const room = await new RoomRepository().findById(roomId);
    if (!room || room.hotel_id !== hotelId) throw Errors.notFound('Room');
    return room;
  }

  /** Tells the TVs of a room to reload, so they arm or drop the alarm. */
  private async notifyRoom(roomId: string): Promise<void> {
    const devices = (await db('devices').where({ room_id: roomId }).select('id')) as { id: string }[];
    for (const d of devices) eventBus.emit('device.config_changed', { deviceId: d.id });
  }

  private async alarmsAllowed(hotelId: string): Promise<boolean> {
    const row = await new WelcomeRepository().find(hotelId);
    const s = readWelcomeSettings(row?.settings);
    return Boolean(row) && s.enabled && s.alarm.enabled;
  }

  async list(scope: HotelScope, hotelId: string): Promise<WakeUpAlarm[]> {
    const hotel = await this.hotel(scope, hotelId);
    const rows = await this.repo.listForHotel(hotelId);
    const out: WakeUpAlarm[] = [];
    for (const r of rows) {
      const cur = await this.current(r, hotel.timezone);
      if (cur) out.push(toAlarm(cur));
    }
    return out.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time) || a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true }));
  }

  private async save(hotel: HotelRow, roomId: string, input: WakeUpAlarmInput, setBy: 'guest' | 'staff', userId: string | null): Promise<WakeUpAlarmListRow> {
    const now = nowIso();
    const existing = await this.repo.findForRoom(roomId);
    const row: WakeUpAlarmRow = {
      id: randomUUID(),
      hotel_id: hotel.id,
      room_id: roomId,
      time: input.time,
      next_date: nextAlarmDate(input.time, localNow(hotel.timezone)),
      repeat_daily: input.repeatDaily,
      set_by: setBy,
      set_by_user: userId,
      last_rang_at: existing?.last_rang_at ?? null,
      created_at: now,
      updated_at: now,
    };
    await this.repo.upsert(row);
    await this.notifyRoom(roomId);
    return (await this.repo.findForRoom(roomId))!;
  }

  async setForRoom(actor: Actor, hotelId: string, roomId: string, input: WakeUpAlarmInput): Promise<WakeUpAlarm> {
    const hotel = await this.hotel(actor.hotelScope, hotelId);
    const room = await this.room(hotelId, roomId);
    const saved = await this.save(hotel, roomId, input, 'staff', actor.ctx.actorId);
    await auditService.record(actor.ctx, {
      action: 'room.wake_up_set',
      entityType: 'room',
      entityId: roomId,
      metadata: { hotelId, number: room.number, time: input.time, date: saved.next_date, repeatDaily: input.repeatDaily },
    });
    return toAlarm(saved);
  }

  async clearForRoom(actor: Actor, hotelId: string, roomId: string): Promise<void> {
    await this.hotel(actor.hotelScope, hotelId);
    const room = await this.room(hotelId, roomId);
    if (!(await this.repo.deleteForRoom(roomId))) throw Errors.notFound('Wake-up alarm');
    await auditService.record(actor.ctx, { action: 'room.wake_up_clear', entityType: 'room', entityId: roomId, metadata: { hotelId, number: room.number } });
    await this.notifyRoom(roomId);
  }

  /** Removes the room's alarm when the guest leaves; part of check-out. */
  async clearOnCheckOut(roomId: string): Promise<void> {
    if (await this.repo.deleteForRoom(roomId)) await this.notifyRoom(roomId);
  }

  // ---- TVs ----

  private async deviceRoom(device: DeviceRow): Promise<{ hotel: HotelRow; roomId: string }> {
    if (!device.hotel_id || !device.room_id) throw Errors.conflict('This TV is not in a room');
    const hotel = await new HotelRepository().findById(device.hotel_id);
    if (!hotel) throw Errors.notFound('Hotel');
    if (!(await this.alarmsAllowed(hotel.id))) throw Errors.conflict('This hotel does not offer wake-up alarms on the TV');
    return { hotel, roomId: device.room_id };
  }

  async setFromDevice(device: DeviceRow, input: WakeUpAlarmInput): Promise<DeviceWakeUpAlarm> {
    const { hotel, roomId } = await this.deviceRoom(device);
    return this.toDevice(await this.save(hotel, roomId, input, 'guest', null));
  }

  async clearFromDevice(device: DeviceRow): Promise<void> {
    const { roomId } = await this.deviceRoom(device);
    if (await this.repo.deleteForRoom(roomId)) await this.notifyRoom(roomId);
  }

  /** A TV rang the alarm: a daily one moves to the next day, a one-time one is done. */
  async rang(device: DeviceRow, alarmId: string): Promise<void> {
    if (!device.hotel_id || !device.room_id) return;
    const row = await this.repo.findForRoom(device.room_id);
    // Already handled by another TV in the room, or set again since.
    if (!row || row.id !== alarmId) return;
    const hotel = await new HotelRepository().findById(device.hotel_id);
    if (!hotel) return;
    const now = new Date();
    if (zonedInstant(hotel.timezone, row.next_date, row.time) > now.getTime() + 60_000) return;
    if (!row.repeat_daily) {
      await this.repo.deleteById(row.id);
    } else {
      let next = addDays(row.next_date, 1);
      const today = localNow(hotel.timezone, now);
      if (next < today.date) next = nextAlarmDate(row.time, today);
      await this.repo.update(row.id, { next_date: next, last_rang_at: now.toISOString() });
    }
    await this.notifyRoom(device.room_id);
  }

  /** The alarm a TV should arm; null when the room has none or the hotel does not offer alarms. */
  async forDevice(device: Pick<DeviceRow, 'room_id'>, hotel: Pick<HotelRow, 'timezone'> | undefined, offered: boolean): Promise<DeviceWakeUpAlarm | null> {
    if (!device.room_id || !hotel || !offered) return null;
    const row = await this.current(await this.repo.findForRoom(device.room_id), hotel.timezone);
    return row ? this.toDevice(row) : null;
  }

  private toDevice(r: WakeUpAlarmRow): DeviceWakeUpAlarm {
    return { id: r.id, time: r.time, date: r.next_date, repeatDaily: Boolean(r.repeat_daily), updatedAt: toIsoRequired(r.updated_at) };
  }
}

export const wakeUpService = new WakeUpService();
