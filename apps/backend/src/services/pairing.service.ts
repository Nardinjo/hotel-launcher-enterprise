import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  PENDING_DEVICE_ONLINE_SECONDS,
  type ClaimPendingDeviceRequest,
  type Device,
  type PairingAnnounceRequest,
  type PairingAnnounceResponse,
  type PairingStatus,
  type PendingDevice,
} from '@hle/shared';
import { db } from '../database/knex.js';
import { DeviceRepository } from '../repositories/device.repository.js';
import { DeviceHistoryRepository } from '../repositories/device-history.repository.js';
import { HotelRepository } from '../repositories/hotel.repository.js';
import { PendingDeviceRepository, type PendingDeviceListRow, type PendingDeviceRow } from '../repositories/pending-device.repository.js';
import { RoomRepository } from '../repositories/room.repository.js';
import { eventBus } from '../realtime/event-bus.js';
import { AppError, Errors } from '../utils/errors.js';
import { nowIso, toIsoRequired } from '../utils/time.js';
import { auditService } from './audit.service.js';
import { deviceService } from './device.service.js';
import { assertHotelAccess } from './hotel-scope.js';
import type { RequestContext } from './request-context.js';
import type { Actor } from './user.service.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Same hash as device secrets: the pending secret becomes the TV's device secret when it is added. */
const hashSecret = (secret: string) => createHash('sha256').update(secret).digest('hex');

/** Without look-alikes (0/O, 1/I/L, U) so staff can read it off the TV screen. */
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';

/** More waiting TVs than this and new ones are turned away until some are added, dismissed or expire. */
export const MAX_PENDING_DEVICES = 1000;
/** A waiting TV that stopped polling this long ago is replaced when the same TV announces itself again. */
const DUPLICATE_AFTER_MS = 2 * 60_000;
/** Waiting TVs not seen for this long are removed. */
export const PENDING_RETENTION_DAYS = 7;
/** Added TVs keep their pending entry this long, so a TV that missed the answer can still pick it up. */
export const CLAIMED_RETENTION_DAYS = 7;

export function generatePairingCode(): string {
  let raw = '';
  for (let i = 0; i < 6; i++) raw += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return `${raw.slice(0, 3)}-${raw.slice(3)}`;
}

/** "::ffff:1.2.3.4" and "1.2.3.4" are the same address. */
export function normalizeIp(ip: string | null | undefined): string {
  const v = (ip ?? '').trim().toLowerCase();
  return v.startsWith('::ffff:') && v.includes('.') ? v.slice(7) : v;
}

function toPendingDevice(row: PendingDeviceListRow, now = Date.now(), viewerIp = ''): PendingDevice {
  const lastSeenAt = toIsoRequired(row.last_seen_at);
  return {
    id: row.id,
    pairingCode: row.pairing_code,
    hardwareId: row.hardware_id,
    serial: row.serial,
    macAddress: row.mac_address,
    manufacturer: row.manufacturer,
    model: row.model,
    androidVersion: row.android_version,
    launcherVersion: row.launcher_version,
    ipAddress: row.ip_address,
    online: now - new Date(lastSeenAt).getTime() <= PENDING_DEVICE_ONLINE_SECONDS * 1000,
    sameNetwork: Boolean(viewerIp) && normalizeIp(row.public_ip) === viewerIp,
    firstSeenAt: toIsoRequired(row.created_at),
    lastSeenAt,
    knownDevice: row.known_device_id
      ? { id: row.known_device_id, name: row.known_device_name ?? '', hotelName: row.known_hotel_name, roomNumber: row.known_room_number }
      : null,
  };
}

class ClaimRace extends Error {}

const unknownPairing = () => new AppError(401, 'PAIRING_UNKNOWN', 'This TV is not waiting to be added; announce it again');

/**
 * Adding TVs without codes. A new TV announces itself and polls; staff see it in the web admin and
 * add it to a hotel and room. Until then it has no device credentials and can reach nothing but its
 * own pairing status.
 */
export class PairingService {
  constructor(private readonly pending = new PendingDeviceRepository()) {}

  async announce(input: PairingAnnounceRequest, ctx: RequestContext): Promise<PairingAnnounceResponse> {
    const now = new Date();
    await this.pending.deleteStaleDuplicates(input.hardwareId, new Date(now.getTime() - DUPLICATE_AFTER_MS).toISOString());
    if ((await this.pending.countUnclaimed()) >= MAX_PENDING_DEVICES) {
      throw Errors.tooManyRequests('Too many TVs are waiting to be added. Add or dismiss some in the web admin first.');
    }
    const secret = randomBytes(32).toString('base64url');
    const row: PendingDeviceRow = {
      id: randomUUID(),
      secret_hash: hashSecret(secret),
      pairing_code: generatePairingCode(),
      hardware_id: input.hardwareId,
      serial: input.serial ?? '',
      mac_address: input.macAddress ?? '',
      manufacturer: input.manufacturer ?? '',
      model: input.model ?? '',
      android_version: input.androidVersion ?? '',
      sdk_int: input.sdkInt ?? 0,
      launcher_version: input.launcherVersion ?? '',
      launcher_version_code: input.launcherVersionCode ?? null,
      ip_address: input.ipAddress || ctx.ipAddress || '',
      public_ip: normalizeIp(ctx.ipAddress),
      claimed_device_id: null,
      claimed_at: null,
      created_at: now.toISOString(),
      last_seen_at: now.toISOString(),
    };
    await this.pending.insert(row);
    return { pendingId: row.id, pendingSecret: secret, pairingCode: row.pairing_code };
  }

  /** Verifies a waiting TV's credentials; null when they don't match. */
  private async authenticate(id: string, secret: string): Promise<PendingDeviceRow | null> {
    if (!UUID_RE.test(id)) return null;
    const row = await this.pending.findById(id);
    if (!row) return null;
    const a = Buffer.from(row.secret_hash, 'hex');
    const b = Buffer.from(hashSecret(secret), 'hex');
    return a.length === b.length && timingSafeEqual(a, b) ? row : null;
  }

  /** What a waiting TV learns when it polls: still waiting, or added (and where). */
  /**
   * `ipAddress` is where the request came from (the hotel's internet address). `localIp` is the
   * address the TV has now on the hotel network: routers may hand it another one while it waits.
   */
  async status(id: string, secret: string, ipAddress?: string | null, localIp?: string | null): Promise<PairingStatus> {
    const row = await this.authenticate(id, secret);
    if (!row) throw unknownPairing();
    await this.pending.touch(row.id, nowIso(), normalizeIp(ipAddress), localIp?.trim() || undefined);
    if (!row.claimed_device_id) return { status: 'pending', pairingCode: row.pairing_code };
    const device = await new DeviceRepository().findById(row.claimed_device_id);
    const hotel = device?.hotel_id ? await new HotelRepository().findById(device.hotel_id) : undefined;
    if (!device || !hotel) throw unknownPairing();
    return { status: 'claimed', deviceId: device.id, hotelId: hotel.id, hotelName: hotel.name };
  }

  /** `viewerIp` is the address the staff member's browser comes from, to mark TVs on the same network. */
  async list(viewerIp?: string | null): Promise<PendingDevice[]> {
    const now = Date.now();
    const viewer = normalizeIp(viewerIp);
    return (await this.pending.listUnclaimed()).map((r) => toPendingDevice(r, now, viewer));
  }

  /**
   * Adds a waiting TV to a hotel (and room). A TV added before (same hardware id) keeps its history
   * and tags; its old credentials stop working.
   */
  async claim(actor: Actor, id: string, input: ClaimPendingDeviceRequest): Promise<Device> {
    const row = await this.pending.findById(id);
    if (!row || row.claimed_device_id) throw Errors.notFound('Waiting TV');
    const hotel = await new HotelRepository().findById(input.hotelId);
    if (!hotel) throw Errors.notFound('Hotel');
    assertHotelAccess(actor.hotelScope, hotel.id);
    const room = input.roomId ? await new RoomRepository().findById(input.roomId) : undefined;
    if (input.roomId && (!room || room.hotel_id !== hotel.id)) throw Errors.validation([{ path: 'roomId', message: 'Room does not belong to this hotel' }]);

    const devices = new DeviceRepository();
    const existing = await devices.findByHardwareId(row.hardware_id);
    const deviceId = existing?.id ?? randomUUID();
    const now = nowIso();
    const facts = {
      serial: row.serial,
      mac_address: row.mac_address,
      manufacturer: row.manufacturer,
      model: row.model,
      android_version: row.android_version,
      sdk_int: Number(row.sdk_int),
      launcher_version: row.launcher_version,
      launcher_version_code: row.launcher_version_code == null ? null : Number(row.launcher_version_code),
      ip_address: row.ip_address,
    };
    const defaultName = room ? `Room ${room.number}` : [row.manufacturer, row.model].filter(Boolean).join(' ') || 'Android TV';
    const name = input.name?.trim() || (existing ? existing.name : defaultName);

    const taken = await db.transaction(async (trx) => {
      const repo = devices.withTransaction(trx);
      if (existing) {
        await repo.update(deviceId, { ...facts, name, secret_hash: row.secret_hash, hotel_id: hotel.id, room_id: room?.id ?? null, status: 'offline', updated_at: now });
      } else {
        await repo.insert({
          id: deviceId,
          hotel_id: hotel.id,
          room_id: room?.id ?? null,
          name,
          hardware_id: row.hardware_id,
          secret_hash: row.secret_hash,
          ...facts,
          status: 'offline',
          metrics: null,
          last_seen_at: null,
          registered_at: now,
          updated_at: now,
        });
      }
      // Throwing rolls the TV changes back too.
      if (!(await this.pending.withTransaction(trx).claim(row.id, deviceId, now))) throw new ClaimRace();
      await new DeviceHistoryRepository(trx).addEvent(deviceId, existing ? 're_enrolled' : 'registered', now, { hotelId: hotel.id, model: facts.model, addedFromDashboard: true });
      await auditService.record(
        actor.ctx,
        {
          action: 'device.claim',
          entityType: 'device',
          entityId: deviceId,
          metadata: { hotelId: hotel.id, roomId: room?.id ?? null, pendingId: row.id, hardwareId: row.hardware_id, model: facts.model, reEnrolled: Boolean(existing) },
        },
        trx,
      );
      return true;
    }).catch((err: unknown) => {
      // Someone else added or dismissed it first, or added the same TV at the same moment.
      if (err instanceof ClaimRace || /unique|duplicate/i.test(String((err as Error)?.message))) return false;
      throw err;
    });
    if (!taken) throw Errors.conflict('This TV was just added or dismissed by someone else');
    if (existing) eventBus.emit('device.revoked', { deviceId });
    deviceService.publish(deviceId);
    return deviceService.get(actor.hotelScope, deviceId);
  }

  async dismiss(actor: Actor, id: string): Promise<void> {
    const row = await this.pending.findById(id);
    if (!row || row.claimed_device_id) throw Errors.notFound('Waiting TV');
    await this.pending.delete(id);
    await auditService.record(actor.ctx, { action: 'device.pending_dismiss', entityType: 'pending_device', entityId: id, metadata: { hardwareId: row.hardware_id, model: row.model, ipAddress: row.ip_address } });
  }

  purge(): Promise<number> {
    const day = 24 * 3_600_000;
    return this.pending.purge(new Date(Date.now() - PENDING_RETENTION_DAYS * day).toISOString(), new Date(Date.now() - CLAIMED_RETENTION_DAYS * day).toISOString());
  }
}

export const pairingService = new PairingService();
