import { db, type DbOrTrx } from '../database/knex.js';

type Ts = string | Date;

export interface PendingDeviceRow {
  id: string;
  secret_hash: string;
  pairing_code: string;
  hardware_id: string;
  serial: string;
  mac_address: string;
  manufacturer: string;
  model: string;
  android_version: string;
  sdk_int: number;
  launcher_version: string;
  launcher_version_code: number | string | null;
  ip_address: string;
  /** The address the TV reaches the server from (the hotel's internet address); '' when unknown. */
  public_ip: string;
  claimed_device_id: string | null;
  claimed_at: Ts | null;
  created_at: Ts;
  last_seen_at: Ts;
}

/** A pending TV joined with the TV of the same hardware id, if one was added before. */
export interface PendingDeviceListRow extends PendingDeviceRow {
  known_device_id: string | null;
  known_device_name: string | null;
  known_hotel_name: string | null;
  known_room_number: string | null;
}

export class PendingDeviceRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  withTransaction(trx: DbOrTrx): PendingDeviceRepository {
    return new PendingDeviceRepository(trx);
  }

  findById(id: string): Promise<PendingDeviceRow | undefined> {
    return this.conn<PendingDeviceRow>('pending_devices').where({ id }).first();
  }

  /** TVs still waiting, most recently seen first. */
  listUnclaimed(): Promise<PendingDeviceListRow[]> {
    return this.conn('pending_devices')
      .leftJoin('devices', 'devices.hardware_id', 'pending_devices.hardware_id')
      .leftJoin('hotels', 'hotels.id', 'devices.hotel_id')
      .leftJoin('rooms', 'rooms.id', 'devices.room_id')
      .whereNull('pending_devices.claimed_device_id')
      .select(
        'pending_devices.*',
        'devices.id as known_device_id',
        'devices.name as known_device_name',
        'hotels.name as known_hotel_name',
        'rooms.number as known_room_number',
      )
      .orderBy('pending_devices.last_seen_at', 'desc')
      .limit(PENDING_LIST_LIMIT);
  }

  async countUnclaimed(): Promise<number> {
    const row = await this.conn('pending_devices').whereNull('claimed_device_id').count<{ n: number | string }[]>({ n: '*' }).first();
    return Number(row?.n ?? 0);
  }

  async insert(row: PendingDeviceRow): Promise<void> {
    await this.conn('pending_devices').insert(row);
  }

  async touch(id: string, lastSeenAt: string, publicIp?: string, localIp?: string): Promise<void> {
    await this.conn('pending_devices')
      .where({ id })
      .update({ last_seen_at: lastSeenAt, ...(publicIp ? { public_ip: publicIp } : {}), ...(localIp ? { ip_address: localIp } : {}) });
  }

  /** Marks the TV added; false when it was added or dismissed meanwhile. */
  async claim(id: string, deviceId: string, at: string): Promise<boolean> {
    return (await this.conn('pending_devices').where({ id }).whereNull('claimed_device_id').update({ claimed_device_id: deviceId, claimed_at: at })) === 1;
  }

  async delete(id: string): Promise<number> {
    return this.conn('pending_devices').where({ id }).whereNull('claimed_device_id').delete();
  }

  /**
   * Earlier announcements of the same TV that stopped polling, such as before a factory reset:
   * removed so one TV does not show up twice. A TV that is still polling is never removed this way.
   */
  async deleteStaleDuplicates(hardwareId: string, seenBefore: string): Promise<number> {
    return this.conn('pending_devices').where({ hardware_id: hardwareId }).whereNull('claimed_device_id').andWhere('last_seen_at', '<', seenBefore).delete();
  }

  /** Waiting TVs not seen since `unclaimedBefore`, and added TVs added before `claimedBefore`. */
  async purge(unclaimedBefore: string, claimedBefore: string): Promise<number> {
    const waiting = await this.conn('pending_devices').whereNull('claimed_device_id').andWhere('last_seen_at', '<', unclaimedBefore).delete();
    const added = await this.conn('pending_devices').whereNotNull('claimed_device_id').andWhere('claimed_at', '<', claimedBefore).delete();
    return waiting + added;
  }
}

/** The list shows at most this many waiting TVs. */
export const PENDING_LIST_LIMIT = 500;
