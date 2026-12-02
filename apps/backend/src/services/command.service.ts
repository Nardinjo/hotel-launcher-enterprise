import { randomUUID } from 'node:crypto';
import {
  COMMAND_INFO,
  COMMAND_MAX_TARGETS,
  COMMAND_STATUSES,
  COMMAND_TTL_DEFAULT_MINUTES,
  type CommandBatch,
  type CommandCounts,
  type CommandMessage,
  type CommandResultMessage,
  type CommandStatus,
  type CommandType,
  type CreateCommandRequest,
  type DeviceCommand,
  type Paginated,
} from '@hle/shared';
import { logger } from '../config/logger.js';
import { db } from '../database/knex.js';
import { eventBus } from '../realtime/event-bus.js';
import {
  CommandRepository,
  type CommandBatchListRow,
  type DeviceCommandListRow,
  type DeviceCommandRow,
} from '../repositories/command.repository.js';
import { HotelRepository } from '../repositories/hotel.repository.js';
import { Errors } from '../utils/errors.js';
import type { PageRequest } from '../utils/pagination.js';
import { parseJson, toIso, toIsoRequired } from '../utils/time.js';
import { auditService } from './audit.service.js';
import { assertHotelAccess, type HotelScope } from './hotel-scope.js';
import type { Actor } from './user.service.js';

/** Sends one command to a connected TV and resolves with its answer; rejects on timeout. */
export type CommandSender = (message: CommandMessage) => Promise<CommandResultMessage>;

/** A CommandSender's rejection when the TV's connection closed before it answered. */
export class CommandConnectionLost extends Error {}

/**
 * Commands a TV may safely get twice: if the TV dropped its connection before answering (Wi-Fi
 * asleep in standby, a new address from the router), these go out again when it reconnects instead
 * of failing. Restarting, erasing app data and setting up other TVs are never sent twice.
 */
const RESEND_SAFE: ReadonlySet<string> = new Set<CommandType>(['reload_config', 'go_home', 'set_volume', 'mute', 'unmute', 'launch_app', 'screen_on', 'screen_off', 'lan_scan']);

const MESSAGE_MAX = 500;

const emptyCounts = (): CommandCounts => Object.fromEntries(COMMAND_STATUSES.map((s) => [s, 0])) as CommandCounts;

function toBatch(row: CommandBatchListRow, counts: Partial<Record<CommandStatus, number>> | undefined): CommandBatch {
  return {
    id: row.id,
    type: row.type,
    payload: parseJson<Record<string, unknown>>(row.payload) ?? {},
    targetLabel: row.target_label,
    hotelId: row.hotel_id,
    hotelName: row.hotel_name,
    total: Number(row.total),
    counts: { ...emptyCounts(), ...counts },
    createdBy: row.created_by_email,
    createdAt: toIsoRequired(row.created_at),
    expiresAt: toIsoRequired(row.expires_at),
  };
}

function toDeviceCommand(row: DeviceCommandListRow): DeviceCommand {
  return {
    id: row.id,
    batchId: row.batch_id,
    deviceId: row.device_id,
    deviceName: row.device_name,
    roomNumber: row.room_number,
    type: row.type,
    payload: parseJson<Record<string, unknown>>(row.payload) ?? {},
    status: row.status,
    message: row.message,
    createdAt: toIsoRequired(row.created_at),
    sentAt: toIso(row.sent_at),
    completedAt: toIso(row.completed_at),
    expiresAt: toIsoRequired(row.expires_at),
  };
}

/** Checks a TV's answer; anything unexpected counts as a failure with an explanation. */
export function normalizeResult(raw: unknown): { status: 'succeeded' | 'failed'; message: string | null } {
  const r = (raw ?? {}) as Partial<CommandResultMessage>;
  if (r.status !== 'succeeded' && r.status !== 'failed') return { status: 'failed', message: 'The TV sent an answer the server does not understand' };
  const text = [typeof r.code === 'string' && r.status === 'failed' ? r.code : null, typeof r.message === 'string' ? r.message : null].filter(Boolean).join(': ');
  return { status: r.status, message: text ? text.slice(0, MESSAGE_MAX) : null };
}

interface TargetDevice {
  id: string;
  hotel_id: string | null;
}

export class CommandService {
  /** Devices currently being delivered to, so two triggers never send a command twice. */
  private readonly delivering = new Map<string, Promise<void>>();
  /** Devices to look at again once the running delivery ends, with the sender of their newest connection. */
  private readonly redeliver = new Map<string, CommandSender>();

  constructor(private readonly commands = new CommandRepository()) {}

  private publish(row: Pick<DeviceCommandRow, 'id' | 'batch_id' | 'device_id' | 'hotel_id'>, status: CommandStatus): void {
    eventBus.emit('command.updated', { batchId: row.batch_id, commandId: row.id, deviceId: row.device_id, hotelId: row.hotel_id, status });
  }

  private async resolveTargets(actor: Actor, target: CreateCommandRequest['target']): Promise<{ devices: TargetDevice[]; label: string }> {
    if ('deviceIds' in target) {
      const ids = [...new Set(target.deviceIds)];
      const q = db('devices').whereIn('id', ids).select('id', 'hotel_id');
      if (!actor.hotelScope.all) q.whereIn('hotel_id', [...actor.hotelScope.hotelIds]);
      const devices = (await q) as TargetDevice[];
      if (devices.length !== ids.length) throw Errors.validation([{ path: 'target.deviceIds', message: 'One or more TVs do not exist or are outside your hotels' }]);
      return { devices, label: ids.length === 1 ? '1 TV' : `${ids.length} TVs` };
    }
    const hotel = await new HotelRepository().findById(target.hotelId);
    if (!hotel) throw Errors.notFound('Hotel');
    assertHotelAccess(actor.hotelScope, hotel.id);
    const q = db('devices').where('devices.hotel_id', hotel.id).select('devices.id', 'devices.hotel_id');
    if (target.tag) q.whereExists((s) => s.select(db.raw('1')).from('device_tags').whereRaw('device_tags.device_id = devices.id').andWhere('device_tags.tag', target.tag!));
    if (target.onlineOnly) q.whereNot('devices.status', 'offline');
    const devices = (await q.limit(COMMAND_MAX_TARGETS + 1)) as TargetDevice[];
    const label = [hotel.name, target.tag ? `tag ${target.tag}` : 'all TVs', target.onlineOnly ? 'online only' : null].filter(Boolean).join(' · ');
    return { devices, label };
  }

  async create(actor: Actor, input: CreateCommandRequest & { payload: Record<string, unknown> }): Promise<CommandBatch> {
    const info = COMMAND_INFO[input.type];
    if (info.privileged && !actor.permissions.has('devices.command.privileged')) {
      throw Errors.forbidden(`${info.label} needs the privileged commands permission`);
    }
    const { devices, label } = await this.resolveTargets(actor, input.target);
    if (!devices.length) throw Errors.validation([{ path: 'target', message: 'No TVs match this target' }]);
    if (devices.length > COMMAND_MAX_TARGETS) throw Errors.validation([{ path: 'target', message: `At most ${COMMAND_MAX_TARGETS} TVs per command` }]);

    const now = new Date();
    const createdAt = now.toISOString();
    const expiresAt = new Date(now.getTime() + (input.ttlMinutes ?? COMMAND_TTL_DEFAULT_MINUTES) * 60_000).toISOString();
    const hotels = new Set(devices.map((d) => d.hotel_id));
    const batchId = randomUUID();
    const rows: DeviceCommandRow[] = devices.map((d) => ({
      id: randomUUID(),
      batch_id: batchId,
      device_id: d.id,
      hotel_id: d.hotel_id,
      type: input.type,
      payload: input.payload,
      status: 'queued',
      message: null,
      created_at: createdAt,
      sent_at: null,
      completed_at: null,
      expires_at: expiresAt,
    }));
    await db.transaction(async (trx) => {
      await new CommandRepository(trx).insertBatch(
        {
          id: batchId,
          type: input.type,
          payload: input.payload,
          target_label: label,
          hotel_id: hotels.size === 1 ? [...hotels][0]! : null,
          total: devices.length,
          created_by: actor.ctx.actorId,
          created_at: createdAt,
          expires_at: expiresAt,
        },
        rows,
      );
      await auditService.record(
        actor.ctx,
        { action: 'device.command', entityType: 'command_batch', entityId: batchId, metadata: { type: input.type, payload: input.payload, target: label, devices: devices.length } },
        trx,
      );
    });
    eventBus.emit('command.dispatch', { deviceIds: devices.map((d) => d.id) });
    return this.getBatch(actor.hotelScope, batchId);
  }

  async listBatches(scope: HotelScope, filter: { hotelId?: string }, page: PageRequest): Promise<Paginated<CommandBatch>> {
    if (filter.hotelId) assertHotelAccess(scope, filter.hotelId);
    return this.commands.listBatches(scope, filter, page, async (rows) => {
      const counts = await this.commands.countsByBatch(rows.map((r) => r.id));
      return rows.map((r) => toBatch(r, counts.get(r.id)));
    });
  }

  async getBatch(scope: HotelScope, id: string): Promise<CommandBatch> {
    const row = await this.commands.findBatch(scope, id);
    if (!row) throw Errors.notFound('Command');
    return toBatch(row, (await this.commands.countsByBatch([id])).get(id));
  }

  async listBatchCommands(scope: HotelScope, id: string, status: CommandStatus | undefined, page: PageRequest): Promise<Paginated<DeviceCommand>> {
    await this.getBatch(scope, id);
    return this.commands.listForBatch(scope, id, status, page, (rows) => rows.map(toDeviceCommand));
  }

  async listForDevice(scope: HotelScope, deviceId: string, page: PageRequest): Promise<Paginated<DeviceCommand>> {
    const device = (await db('devices').where({ id: deviceId }).first('hotel_id')) as { hotel_id: string | null } | undefined;
    if (!device) throw Errors.notFound('Device');
    assertHotelAccess(scope, device.hotel_id, 'Device');
    return this.commands.listForDevice(deviceId, page, (rows) => rows.map(toDeviceCommand));
  }

  async cancel(actor: Actor, id: string): Promise<CommandBatch> {
    const batch = await this.getBatch(actor.hotelScope, id);
    const cancelled = await db.transaction(async (trx) => {
      const rows = await new CommandRepository(trx).cancelQueued(id, new Date().toISOString());
      if (rows.length) {
        await auditService.record(actor.ctx, { action: 'device.command_cancel', entityType: 'command_batch', entityId: id, metadata: { type: batch.type, cancelled: rows.length } }, trx);
      }
      return rows;
    });
    for (const r of cancelled) this.publish({ ...r, batch_id: id }, 'cancelled');
    return this.getBatch(actor.hotelScope, id);
  }

  /**
   * Sends a connected TV its queued commands, oldest first, one at a time. Each command is
   * claimed (queued → sent) before it is sent, so it reaches the TV at most once even if several
   * triggers race; a TV that does not answer in time gets the command marked failed, not resent.
   */
  deliverPending(deviceId: string, send: CommandSender): Promise<void> {
    const running = this.delivering.get(deviceId);
    if (running) {
      // A TV that reconnected meanwhile gets the rest over its new connection, not the dead one.
      this.redeliver.set(deviceId, send);
      return running;
    }
    const run = (async () => {
      do {
        send = this.redeliver.get(deviceId) ?? send;
        this.redeliver.delete(deviceId);
        for (const cmd of await this.commands.pendingFor(deviceId, new Date().toISOString())) {
          // The connection is gone: the rest waits for the TV to reconnect.
          if ((await this.deliverOne(cmd, send)) === 'connection_lost') break;
        }
      } while (this.redeliver.has(deviceId));
    })()
      .catch((err: unknown) => logger.error({ err, deviceId }, 'Command delivery failed'))
      .finally(() => this.delivering.delete(deviceId));
    this.delivering.set(deviceId, run);
    return run;
  }

  private async deliverOne(cmd: DeviceCommandRow, send: CommandSender): Promise<'done' | 'connection_lost'> {
    if (!(await this.commands.transition(cmd.id, ['queued'], { status: 'sent', sent_at: new Date().toISOString() }))) return 'done';
    this.publish(cmd, 'sent');
    let outcome: { status: 'succeeded' | 'failed'; message: string | null };
    try {
      outcome = normalizeResult(await send({ id: cmd.id, type: cmd.type as CommandType, payload: parseJson<Record<string, unknown>>(cmd.payload) ?? {} }));
    } catch (err) {
      const lost = err instanceof CommandConnectionLost;
      if (lost && RESEND_SAFE.has(cmd.type)) {
        // Back in the queue until it expires; delivered again when the TV reconnects.
        if (await this.commands.transition(cmd.id, ['sent'], { status: 'queued', sent_at: null, message: 'The TV lost its connection; sending again when it is back' })) {
          this.publish(cmd, 'queued');
        }
        return 'connection_lost';
      }
      outcome = {
        status: 'failed',
        message: lost
          ? 'The TV lost its connection before answering. Check whether it ran before sending again'
          : 'The TV did not answer in time. It may have lost its connection; check it before sending again',
      };
      await this.commands.transition(cmd.id, ['sent'], { status: outcome.status, message: outcome.message, completed_at: new Date().toISOString() });
      this.publish(cmd, outcome.status);
      return lost ? 'connection_lost' : 'done';
    }
    await this.commands.transition(cmd.id, ['sent'], { status: outcome.status, message: outcome.message, completed_at: new Date().toISOString() });
    this.publish(cmd, outcome.status);
    return 'done';
  }

  /** Marks queued commands past their deadline as expired. */
  async expireDue(): Promise<number> {
    const expired = await this.commands.expire(new Date().toISOString());
    for (const r of expired) this.publish(r, 'expired');
    return expired.length;
  }
}

export const commandService = new CommandService();
