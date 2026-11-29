import type { CommandStatus, CommandType } from '@hle/shared';
import { db, type DbOrTrx } from '../database/knex.js';
import { applyHotelScope, type HotelScope } from '../services/hotel-scope.js';
import { paginate, type PageRequest } from '../utils/pagination.js';

export interface CommandBatchRow {
  id: string;
  type: CommandType;
  payload: unknown;
  target_label: string;
  hotel_id: string | null;
  total: number;
  created_by: string | null;
  created_at: string | Date;
  expires_at: string | Date;
}

export interface CommandBatchListRow extends CommandBatchRow {
  hotel_name: string | null;
  created_by_email: string | null;
}

export interface DeviceCommandRow {
  id: string;
  batch_id: string;
  device_id: string;
  hotel_id: string | null;
  type: CommandType;
  payload: unknown;
  status: CommandStatus;
  message: string | null;
  created_at: string | Date;
  sent_at: string | Date | null;
  completed_at: string | Date | null;
  expires_at: string | Date;
}

export interface DeviceCommandListRow extends DeviceCommandRow {
  device_name: string | null;
  room_number: string | null;
}

export class CommandRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  async insertBatch(batch: CommandBatchRow, commands: DeviceCommandRow[]): Promise<void> {
    await this.conn('command_batches').insert({ ...batch, payload: JSON.stringify(batch.payload) });
    const rows = commands.map((c) => ({ ...c, payload: JSON.stringify(c.payload) }));
    for (let i = 0; i < rows.length; i += 500) await this.conn('device_commands').insert(rows.slice(i, i + 500));
  }

  private batches(scope: HotelScope) {
    const q = this.conn('command_batches as b')
      .leftJoin('hotels as h', 'h.id', 'b.hotel_id')
      .leftJoin('users as u', 'u.id', 'b.created_by')
      .select('b.*', 'h.name as hotel_name', 'u.email as created_by_email');
    // Batches spanning several hotels are only visible to all-hotel users.
    return applyHotelScope(q, 'b.hotel_id', scope);
  }

  findBatch(scope: HotelScope, id: string): Promise<CommandBatchListRow | undefined> {
    return this.batches(scope).where('b.id', id).first();
  }

  listBatches<Out>(scope: HotelScope, filter: { hotelId?: string }, page: PageRequest, map: (rows: CommandBatchListRow[]) => Promise<Out[]>) {
    const q = this.batches(scope);
    if (filter.hotelId) q.where('b.hotel_id', filter.hotelId);
    return paginate<CommandBatchListRow, Out>(q, page, [{ column: 'b.created_at', order: 'desc' }, { column: 'b.id', order: 'asc' }], map);
  }

  async countsByBatch(batchIds: string[]): Promise<Map<string, Partial<Record<CommandStatus, number>>>> {
    const map = new Map<string, Partial<Record<CommandStatus, number>>>();
    if (!batchIds.length) return map;
    const rows = (await this.conn('device_commands').whereIn('batch_id', batchIds).groupBy('batch_id', 'status').select('batch_id', 'status').count({ n: '*' })) as {
      batch_id: string;
      status: CommandStatus;
      n: number | string;
    }[];
    for (const r of rows) map.set(r.batch_id, { ...(map.get(r.batch_id) ?? {}), [r.status]: Number(r.n) });
    return map;
  }

  private commands() {
    return this.conn('device_commands as c')
      .leftJoin('devices as d', 'd.id', 'c.device_id')
      .leftJoin('rooms as r', 'r.id', 'd.room_id')
      .select('c.*', 'd.name as device_name', 'r.number as room_number');
  }

  listForBatch<Out>(scope: HotelScope, batchId: string, status: CommandStatus | undefined, page: PageRequest, map: (rows: DeviceCommandListRow[]) => Out[]) {
    const q = applyHotelScope(this.commands().where('c.batch_id', batchId), 'c.hotel_id', scope);
    if (status) q.where('c.status', status);
    return paginate<DeviceCommandListRow, Out>(q, page, [{ column: 'd.name', order: 'asc' }, { column: 'c.id', order: 'asc' }], map);
  }

  listForDevice<Out>(deviceId: string, page: PageRequest, map: (rows: DeviceCommandListRow[]) => Out[]) {
    return paginate<DeviceCommandListRow, Out>(this.commands().where('c.device_id', deviceId), page, [{ column: 'c.created_at', order: 'desc' }, { column: 'c.id', order: 'asc' }], map);
  }

  /** Queued, unexpired commands for a TV, oldest first. */
  pendingFor(deviceId: string, nowIso: string): Promise<DeviceCommandRow[]> {
    return this.conn<DeviceCommandRow>('device_commands').where({ device_id: deviceId, status: 'queued' }).andWhere('expires_at', '>', nowIso).orderBy([{ column: 'created_at', order: 'asc' }, { column: 'id', order: 'asc' }]);
  }

  /** Moves a command from one status to another; false when it was no longer in `from`. */
  async transition(id: string, from: CommandStatus[], patch: Partial<DeviceCommandRow> & { status: CommandStatus }): Promise<boolean> {
    return (await this.conn('device_commands').where({ id }).whereIn('status', from).update(patch)) > 0;
  }

  findById(id: string): Promise<DeviceCommandRow | undefined> {
    return this.conn<DeviceCommandRow>('device_commands').where({ id }).first();
  }

  /** Expires queued commands past their deadline and returns them. */
  async expire(nowIso: string): Promise<Pick<DeviceCommandRow, 'id' | 'batch_id' | 'device_id' | 'hotel_id'>[]> {
    const due = (await this.conn('device_commands').where('status', 'queued').andWhere('expires_at', '<=', nowIso).select('id', 'batch_id', 'device_id', 'hotel_id').limit(5000)) as Pick<
      DeviceCommandRow,
      'id' | 'batch_id' | 'device_id' | 'hotel_id'
    >[];
    for (let i = 0; i < due.length; i += 500) {
      await this.conn('device_commands').whereIn('id', due.slice(i, i + 500).map((d) => d.id)).andWhere('status', 'queued').update({ status: 'expired', completed_at: nowIso, message: 'The TV did not connect before the command expired' });
    }
    return due;
  }

  async cancelQueued(batchId: string, nowIso: string): Promise<Pick<DeviceCommandRow, 'id' | 'device_id' | 'hotel_id'>[]> {
    const rows = (await this.conn('device_commands').where({ batch_id: batchId, status: 'queued' }).select('id', 'device_id', 'hotel_id')) as Pick<DeviceCommandRow, 'id' | 'device_id' | 'hotel_id'>[];
    await this.conn('device_commands').where({ batch_id: batchId, status: 'queued' }).update({ status: 'cancelled', completed_at: nowIso, message: 'Cancelled before delivery' });
    return rows;
  }

  async purge(beforeIso: string): Promise<number> {
    return this.conn('command_batches').where('created_at', '<', beforeIso).delete();
  }
}
