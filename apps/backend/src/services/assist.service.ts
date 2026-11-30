import { randomUUID } from 'node:crypto';
import {
  ASSIST_CONSENT_SECONDS,
  ASSIST_FRAME_MAX_BYTES,
  ASSIST_LOG_MAX_BYTES,
  ASSIST_MAX_MINUTES,
  ASSIST_SCREENSHOT_TIMEOUT_SECONDS,
  type AssistAck,
  type AssistCapabilities,
  type AssistConsent,
  type AssistEndReason,
  type AssistKey,
  type AssistReach,
  type AssistScreenshot,
  type AssistScreenshotAck,
  type AssistScreenshotMessage,
  type AssistSession,
  type AssistStartMessage,
  type AssistStateMessage,
  type AssistStatus,
  type Paginated,
} from '@hle/shared';
import { db } from '../database/knex.js';
import { deviceGateway, DeviceUnreachableError } from '../realtime/device-gateway.js';
import { eventBus } from '../realtime/event-bus.js';
import { AssistRepository, type AssistListFilter, type AssistSessionListRow } from '../repositories/assist.repository.js';
import { DeviceRepository } from '../repositories/device.repository.js';
import { RoomRepository } from '../repositories/room.repository.js';
import { StayRepository } from '../repositories/stay.repository.js';
import type { RoomRow } from '../models/fleet.model.js';
import { Errors } from '../utils/errors.js';
import { nowIso, parseJson, toIso, toIsoRequired } from '../utils/time.js';
import { auditService } from './audit.service.js';
import { assertHotelAccess, type HotelScope } from './hotel-scope.js';
import { systemContext } from './request-context.js';
import type { Actor } from './user.service.js';

const START_TIMEOUT_MS = 10_000;
const KEY_TIMEOUT_MS = 5_000;
const LOGS_TIMEOUT_MS = 20_000;

export function toAssistSession(r: AssistSessionListRow): AssistSession {
  return {
    id: r.id,
    deviceId: r.device_id,
    deviceName: r.device_name,
    hotelId: r.hotel_id,
    hotelName: r.hotel_name,
    roomNumber: r.room_number,
    startedBy: r.started_by_name,
    status: r.status as AssistStatus,
    consent: r.consent as AssistConsent,
    startedAt: toIsoRequired(r.started_at),
    endedAt: toIso(r.ended_at),
    endReason: (r.end_reason as AssistEndReason | null) ?? null,
    keyCount: Number(r.key_count),
    capabilities: parseJson<AssistCapabilities>(r.capabilities),
    logsCollectedAt: toIso(r.logs_collected_at),
    logsBytes: r.logs_bytes == null ? null : Number(r.logs_bytes),
  };
}

/** Whether an open session has outlived its limits at `now`. */
export function expiredReason(s: { status: string; startedAt: string }, now: number): AssistEndReason | null {
  const age = now - Date.parse(s.startedAt);
  if (s.status === 'waiting_consent' && age > (ASSIST_CONSENT_SECONDS + 15) * 1000) return 'consent_timeout';
  if (s.status !== 'ended' && age > ASSIST_MAX_MINUTES * 60_000) return 'time_limit';
  return null;
}

/** The TV sends the JPEG as base64 text; binary is accepted too. */
function toBuffer(value: unknown): Buffer | null {
  if (typeof value === 'string') return Buffer.from(value, 'base64');
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  if (value instanceof ArrayBuffer) return Buffer.from(new Uint8Array(value));
  return null;
}

export class AssistService {
  /** Active session per TV, so frames are checked without a query each. */
  private readonly activeByDevice = new Map<string, string>();

  constructor(private readonly repo = new AssistRepository()) {}

  private async publish(id: string): Promise<AssistSession> {
    const row = await this.repo.find(id);
    if (!row) throw Errors.notFound('Assistance session');
    const session = toAssistSession(row);
    if (session.status === 'active') this.activeByDevice.set(session.deviceId, session.id);
    else if (this.activeByDevice.get(session.deviceId) === session.id) this.activeByDevice.delete(session.deviceId);
    eventBus.emit('assist.session', session);
    return session;
  }

  private async findVisible(scope: HotelScope, id: string): Promise<AssistSessionListRow> {
    const row = await this.repo.find(id);
    if (!row) throw Errors.notFound('Assistance session');
    assertHotelAccess(scope, row.hotel_id, 'Assistance session');
    return row;
  }

  list(scope: HotelScope, filter: AssistListFilter, page: { page: number; pageSize: number }): Promise<Paginated<AssistSession>> {
    return this.repo.list(scope, filter, page, (rows) => rows.map(toAssistSession));
  }

  async get(scope: HotelScope, id: string): Promise<AssistSession> {
    return toAssistSession(await this.findVisible(scope, id));
  }

  async start(actor: Actor, deviceId: string): Promise<AssistSession> {
    const device = await new DeviceRepository().findById(deviceId);
    if (!device) throw Errors.notFound('Device');
    assertHotelAccess(actor.hotelScope, device.hotel_id, 'Device');
    const open = await this.repo.openForDevice(deviceId);
    if (open) {
      if (open.started_by === actor.ctx.actorId) return toAssistSession(open);
      throw Errors.conflict(`${open.started_by_name ?? 'Someone'} is already helping on this TV`, { sessionId: open.id });
    }
    if (!deviceGateway.isConnected(deviceId)) throw Errors.conflict('The TV is offline, so it cannot be reached right now');
    const room = device.room_id ? await new RoomRepository().findById(device.room_id) : undefined;
    const allowedEarlier = room?.occupied ? await this.guestAllowedThisStay(deviceId, room) : false;
    const needsConsent = Boolean(room?.occupied) && !allowedEarlier;
    const id = randomUUID();
    await db.transaction(async (trx) => {
      await new AssistRepository(trx).insert({
        id,
        device_id: deviceId,
        hotel_id: device.hotel_id,
        started_by: actor.ctx.actorId,
        status: needsConsent ? 'waiting_consent' : 'active',
        consent: needsConsent ? 'pending' : allowedEarlier ? 'granted_earlier' : 'not_needed',
        started_at: nowIso(),
        ended_at: null,
        end_reason: null,
        key_count: 0,
        capabilities: null,
        logs: null,
        logs_collected_at: null,
      });
      await auditService.record(actor.ctx, { action: 'assist.start', entityType: 'device', entityId: deviceId, metadata: { sessionId: id, needsConsent, allowedEarlier } }, trx);
    });
    const staffName = ((await db('users').where({ id: actor.ctx.actorId }).first('full_name')) as { full_name: string } | undefined)?.full_name ?? 'Hotel staff';
    const message: AssistStartMessage = { sessionId: id, staffName, needsConsent, consentSeconds: ASSIST_CONSENT_SECONDS };
    try {
      const ack = await deviceGateway.request<AssistAck>(deviceId, 'assistStart', message, START_TIMEOUT_MS);
      if (!ack?.ok) {
        await this.finish(id, 'tv_unreachable');
        throw Errors.conflict(ack?.error ?? 'The TV refused remote assistance');
      }
    } catch (err) {
      if (!(err instanceof DeviceUnreachableError)) throw err;
      await this.finish(id, 'tv_unreachable');
      throw Errors.conflict('The TV did not answer. Check that it is on and try again.');
    }
    return this.publish(id);
  }

  private async finish(id: string, reason: AssistEndReason): Promise<boolean> {
    return this.repo.updateOpen(id, { status: 'ended', ended_at: nowIso(), end_reason: reason });
  }

  /** Ends a session, tells the TV (unless it ended there) and the viewers. */
  private async close(row: AssistSessionListRow, reason: AssistEndReason): Promise<AssistSession | null> {
    if (!(await this.finish(row.id, reason))) return null;
    if (reason !== 'ended_on_tv' && reason !== 'tv_disconnected') deviceGateway.emit(row.device_id, 'assistEnd', { sessionId: row.id, reason });
    return this.publish(row.id);
  }

  /**
   * Whether the guest in this room already allowed help on this TV during their stay, so they are
   * not asked again. The stay starts at check-in; a room marked occupied without a check-in counts
   * from its last change.
   */
  private async guestAllowedThisStay(deviceId: string, room: RoomRow): Promise<boolean> {
    const stay = await new StayRepository().findOpen(room.id);
    const since = toIsoRequired(stay?.checked_in_at ?? room.updated_at);
    return this.repo.guestAllowedSince(deviceId, since);
  }

  /**
   * One picture of what the TV shows right now. Not while a guest is checked in, unless the guest
   * already allowed remote assistance on this TV during their stay: they are asked there.
   */
  async screenshot(actor: Actor, deviceId: string): Promise<AssistScreenshot> {
    const device = await new DeviceRepository().findById(deviceId);
    if (!device) throw Errors.notFound('Device');
    assertHotelAccess(actor.hotelScope, device.hotel_id, 'Device');
    if (!deviceGateway.isConnected(deviceId)) throw Errors.conflict('The TV is offline, so it cannot be reached right now');
    const room = device.room_id ? await new RoomRepository().findById(device.room_id) : undefined;
    if (room?.occupied && !(await this.guestAllowedThisStay(deviceId, room))) {
      throw Errors.conflict(`A guest is checked in to room ${room.number}, so a screenshot needs their permission. Use Remote assistance, which asks the guest first.`);
    }
    const staffName = ((await db('users').where({ id: actor.ctx.actorId }).first('full_name')) as { full_name: string } | undefined)?.full_name ?? 'Hotel staff';
    const message: AssistScreenshotMessage = { staffName };
    let ack: AssistScreenshotAck | undefined;
    try {
      ack = await deviceGateway.request<AssistScreenshotAck>(deviceId, 'assistScreenshot', message, ASSIST_SCREENSHOT_TIMEOUT_SECONDS * 1000);
    } catch (err) {
      if (!(err instanceof DeviceUnreachableError)) throw err;
      throw Errors.conflict('The TV did not answer. If its Hotel Launcher is older than this feature, update it first, then try again.');
    }
    if (!ack?.ok) throw Errors.conflict(ack?.error ?? 'The TV could not take a screenshot');
    const image = toBuffer(ack.image);
    const width = Number(ack.width);
    const height = Number(ack.height);
    if (!image?.length || image.length > ASSIST_FRAME_MAX_BYTES || !(width > 0 && width <= 8192) || !(height > 0 && height <= 8192)) {
      throw Errors.conflict('The TV sent a screenshot that could not be used');
    }
    const reach: AssistReach = ack.reach === 'full' || ack.reach === 'launcher' ? ack.reach : 'launcher';
    await auditService.record(actor.ctx, { action: 'assist.screenshot', entityType: 'device', entityId: deviceId, metadata: { reach, occupied: Boolean(room?.occupied) } });
    return { deviceId, image: `data:image/jpeg;base64,${image.toString('base64')}`, width, height, reach, takenAt: nowIso() };
  }

  async end(actor: Actor, id: string): Promise<AssistSession> {
    const row = await this.findVisible(actor.hotelScope, id);
    if (row.status === 'ended') throw Errors.conflict('This session has already ended');
    await auditService.record(actor.ctx, { action: 'assist.end', entityType: 'device', entityId: row.device_id, metadata: { sessionId: id, keyCount: Number(row.key_count) } });
    return (await this.close(row, 'ended_by_staff')) ?? toAssistSession((await this.repo.find(id))!);
  }

  async key(scope: HotelScope, id: string, key: AssistKey): Promise<AssistAck> {
    const row = await this.findVisible(scope, id);
    if (row.status !== 'active') return { ok: false, error: row.status === 'ended' ? 'The session has ended' : 'Waiting for the guest to allow it' };
    try {
      const ack = await deviceGateway.request<AssistAck>(row.device_id, 'assistKey', { sessionId: id, key }, KEY_TIMEOUT_MS);
      if (ack?.ok) await this.repo.addKey(id);
      return ack ?? { ok: false, error: 'No answer' };
    } catch (err) {
      if (err instanceof DeviceUnreachableError) return { ok: false, error: err.message };
      throw err;
    }
  }

  async collectLogs(actor: Actor, id: string): Promise<AssistSession> {
    const row = await this.findVisible(actor.hotelScope, id);
    if (row.status !== 'active') throw Errors.conflict('Logs can be collected while the session is active');
    let ack: AssistAck & { text?: string };
    try {
      ack = await deviceGateway.request<AssistAck & { text?: string }>(row.device_id, 'assistLogs', { sessionId: id }, LOGS_TIMEOUT_MS);
    } catch (err) {
      if (err instanceof DeviceUnreachableError) throw Errors.conflict(err.message);
      throw err;
    }
    if (!ack?.ok || typeof ack.text !== 'string') throw Errors.conflict(ack?.error ?? 'The TV sent no logs');
    // Keep the newest lines when the TV sent more than allowed.
    const text = Buffer.byteLength(ack.text) > ASSIST_LOG_MAX_BYTES ? Buffer.from(ack.text).subarray(-ASSIST_LOG_MAX_BYTES).toString('utf8') : ack.text;
    await db.transaction(async (trx) => {
      await new AssistRepository(trx).updateOpen(id, { logs: text, logs_collected_at: nowIso() });
      await auditService.record(actor.ctx, { action: 'assist.logs', entityType: 'device', entityId: row.device_id, metadata: { sessionId: id, bytes: Buffer.byteLength(text) } }, trx);
    });
    return this.publish(id);
  }

  async logs(scope: HotelScope, id: string): Promise<{ text: string; fileName: string }> {
    const row = await this.findVisible(scope, id);
    const text = await this.repo.logs(id);
    if (text === null) throw Errors.notFound('Logs');
    const day = toIsoRequired(row.logs_collected_at ?? row.started_at).slice(0, 16).replace(/[:T]/g, '-');
    return { text, fileName: `tv-logs-${row.device_name.replace(/[^\w.-]+/g, '_')}-${day}.txt` };
  }

  // ---- From the TV ----

  /** The open session `sessionId` of this TV, or nothing. */
  private async ofDevice(deviceId: string, sessionId: string): Promise<AssistSessionListRow | null> {
    const row = await this.repo.find(sessionId);
    return row && row.device_id === deviceId && row.status !== 'ended' ? row : null;
  }

  async consent(deviceId: string, sessionId: string, granted: boolean): Promise<void> {
    const row = await this.ofDevice(deviceId, sessionId);
    if (!row || row.status !== 'waiting_consent') return;
    await auditService.recordSafe(systemContext, { action: granted ? 'assist.consent_granted' : 'assist.consent_declined', entityType: 'device', entityId: deviceId, metadata: { sessionId } });
    if (granted) {
      if (await this.repo.updateOpen(sessionId, { status: 'active', consent: 'granted' })) await this.publish(sessionId);
    } else {
      await this.repo.updateOpen(sessionId, { consent: 'declined' });
      await this.close(row, 'declined');
    }
  }

  async state(deviceId: string, msg: AssistStateMessage): Promise<void> {
    const row = await this.ofDevice(deviceId, msg.sessionId);
    if (!row) return;
    const capabilities: AssistCapabilities = { screen: msg.screen, keys: msg.keys, foregroundApp: msg.foregroundApp };
    if (row.capabilities === JSON.stringify(capabilities)) return;
    if (await this.repo.updateOpen(row.id, { capabilities: JSON.stringify(capabilities) })) await this.publish(row.id);
  }

  /** Passes a screen frame to the viewers if the session is active and the frame is a sensible size. */
  frame(deviceId: string, sessionId: string, image: Buffer, width: number, height: number): boolean {
    if (this.activeByDevice.get(deviceId) !== sessionId) return false;
    if (!image.length || image.length > ASSIST_FRAME_MAX_BYTES) return false;
    const bytes = new Uint8Array(image);
    eventBus.emit('assist.frame', { sessionId, image: bytes.buffer, width, height, at: nowIso() });
    return true;
  }

  async endedOnTv(deviceId: string, sessionId: string): Promise<void> {
    const row = await this.ofDevice(deviceId, sessionId);
    if (row) await this.close(row, 'ended_on_tv');
  }

  async deviceDisconnected(deviceId: string): Promise<void> {
    const row = await this.repo.openForDevice(deviceId);
    if (row) await this.close(row, 'tv_disconnected');
  }

  // ---- Upkeep ----

  /** Ends sessions past their time limits. */
  async sweep(now = Date.now()): Promise<number> {
    let ended = 0;
    for (const row of await this.repo.open()) {
      const reason = expiredReason({ status: row.status, startedAt: toIsoRequired(row.started_at) }, now);
      if (reason && (await this.close(row, reason))) ended++;
    }
    return ended;
  }

  /** At start-up: sessions of a previous process cannot continue, because their TVs reconnect afresh. */
  async closeAll(): Promise<number> {
    let ended = 0;
    for (const row of await this.repo.open()) if (await this.finish(row.id, 'tv_disconnected')) ended++;
    this.activeByDevice.clear();
    return ended;
  }
}

export const assistService = new AssistService();
