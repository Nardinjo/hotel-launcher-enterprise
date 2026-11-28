import { randomUUID } from 'node:crypto';
import { ROOM_IMPORT_MAX_ROWS, ROOM_STATUSES, type RoomImportIssue, type RoomImportResult, type RoomStatus } from '@hle/shared';
import { db } from '../database/knex.js';
import type { RoomRow } from '../models/fleet.model.js';
import { HotelRepository } from '../repositories/hotel.repository.js';
import { RoomRepository } from '../repositories/room.repository.js';
import { eventBus } from '../realtime/event-bus.js';
import { csvCell, parseCsv } from '../utils/csv.js';
import { Errors } from '../utils/errors.js';
import { nowIso } from '../utils/time.js';
import { auditService } from './audit.service.js';
import { assertHotelAccess, type HotelScope } from './hotel-scope.js';
import type { Actor } from './user.service.js';

type Field = 'number' | 'floor' | 'roomType' | 'status' | 'occupied' | 'notes';

/** Accepted header spellings (lower-case, without spaces, dashes or underscores). */
const HEADER_ALIASES: Record<Field, string[]> = {
  number: ['number', 'room', 'roomnumber', 'roomno', 'room#', 'no'],
  floor: ['floor', 'level'],
  roomType: ['roomtype', 'type', 'category'],
  status: ['status', 'state'],
  occupied: ['occupied', 'occupancy'],
  notes: ['notes', 'note', 'comments', 'comment'],
};
const MAX_LENGTH: Partial<Record<Field, number>> = { number: 32, floor: 16, roomType: 64, notes: 5000 };
const STATUS_ALIASES: Record<string, RoomStatus> = {
  available: 'available',
  ok: 'available',
  maintenance: 'maintenance',
  outoforder: 'out_of_order',
  ooo: 'out_of_order',
};
const TRUE_VALUES = ['yes', 'y', 'true', '1', 'occupied'];
const FALSE_VALUES = ['no', 'n', 'false', '0', 'vacant', 'free'];

export const ROOM_EXPORT_COLUMNS = ['number', 'floor', 'room_type', 'status', 'occupied', 'notes'] as const;

const squash = (s: string) => s.trim().toLowerCase().replace(/[\s_-]/g, '');

interface ParsedRow {
  line: number;
  values: Partial<{ number: string; floor: string; roomType: string; status: RoomStatus; occupied: boolean; notes: string }>;
}

export interface RoomImportOptions {
  mode: 'upsert' | 'create';
  dryRun: boolean;
}

export class RoomImportService {
  private async assertHotel(scope: HotelScope, hotelId: string): Promise<void> {
    if (!(await new HotelRepository().findById(hotelId))) throw Errors.notFound('Hotel');
    assertHotelAccess(scope, hotelId);
  }

  /** Validates the whole file first; rows are written only when every row is valid, in one transaction. */
  async import(actor: Actor, hotelId: string, csv: string, options: RoomImportOptions): Promise<RoomImportResult> {
    await this.assertHotel(actor.hotelScope, hotelId);
    const errors: RoomImportIssue[] = [];
    const result = (rows: number, created = 0, updated = 0, unchanged = 0, applied = false): RoomImportResult => ({
      dryRun: options.dryRun, applied, rows, created, updated, unchanged, errors,
    });

    let records;
    try {
      records = parseCsv(csv);
    } catch (err) {
      errors.push({ line: 1, message: (err as Error).message });
      return result(0);
    }
    const [header, ...data] = records;
    if (!header) {
      errors.push({ line: 1, message: 'The file is empty' });
      return result(0);
    }
    const columns = new Map<number, Field>();
    header.cells.forEach((name, index) => {
      const key = squash(name);
      const field = (Object.keys(HEADER_ALIASES) as Field[]).find((f) => HEADER_ALIASES[f].includes(key));
      if (field && ![...columns.values()].includes(field)) columns.set(index, field);
    });
    if (![...columns.values()].includes('number')) {
      errors.push({ line: header.line, message: 'Missing a "number" column (room number). Expected columns: number, floor, room_type, status, occupied, notes' });
      return result(0);
    }
    if (data.length > ROOM_IMPORT_MAX_ROWS) {
      errors.push({ line: header.line, message: `The file has ${data.length} rooms; the limit is ${ROOM_IMPORT_MAX_ROWS} per import` });
      return result(data.length);
    }

    const parsed: ParsedRow[] = [];
    const seen = new Map<string, number>();
    for (const record of data) {
      const row: ParsedRow = { line: record.line, values: {} };
      let ok = true;
      const fail = (message: string) => {
        errors.push({ line: record.line, message });
        ok = false;
      };
      if (record.cells.length > header.cells.length) fail(`Has ${record.cells.length} cells but the header has ${header.cells.length}`);
      for (const [index, field] of columns) {
        let raw = (record.cells[index] ?? '').trim();
        // Undo the formula guard our own export adds (e.g. a basement floor "-1" exported as "'-1").
        if (/^'[=+\-@]/.test(raw)) raw = raw.slice(1);
        const max = MAX_LENGTH[field];
        if (max && raw.length > max) {
          fail(`${field} is longer than ${max} characters`);
          continue;
        }
        if (raw === '' && field !== 'number') continue; // blank cells leave existing values unchanged
        switch (field) {
          case 'number':
            if (!raw) fail('Room number is empty');
            else row.values.number = raw;
            break;
          case 'status': {
            const status = STATUS_ALIASES[squash(raw)];
            if (!status) fail(`Unknown status "${raw}". Use ${ROOM_STATUSES.join(', ')}`);
            else row.values.status = status;
            break;
          }
          case 'occupied': {
            const v = raw.toLowerCase();
            if (TRUE_VALUES.includes(v)) row.values.occupied = true;
            else if (FALSE_VALUES.includes(v)) row.values.occupied = false;
            else fail(`Occupied must be yes or no, not "${raw}"`);
            break;
          }
          default:
            row.values[field] = raw;
        }
      }
      if (row.values.number) {
        const previous = seen.get(row.values.number);
        if (previous) fail(`Room ${row.values.number} is also on line ${previous}`);
        else seen.set(row.values.number, record.line);
      }
      if (ok) parsed.push(row);
    }

    const existing = new Map(((await db<RoomRow>('rooms').where({ hotel_id: hotelId }).select('*')) as RoomRow[]).map((r) => [r.number, r]));
    const withGuest = new Set(
      ((await db('room_stays').where({ hotel_id: hotelId }).whereNull('checked_out_at').select('room_id')) as { room_id: string }[]).map((r) => r.room_id),
    );
    const now = nowIso();
    const inserts: RoomRow[] = [];
    const updates: { id: string; patch: Partial<RoomRow> }[] = [];
    let unchanged = 0;
    for (const { line, values } of parsed) {
      const current = existing.get(values.number!);
      if (!current) {
        inserts.push({
          id: randomUUID(),
          hotel_id: hotelId,
          number: values.number!,
          floor: values.floor ?? '',
          room_type: values.roomType ?? '',
          status: values.status ?? 'available',
          occupied: values.occupied ?? false,
          notes: values.notes ?? '',
          created_at: now,
          updated_at: now,
        });
        continue;
      }
      if (options.mode === 'create') {
        errors.push({ line, message: `Room ${values.number} already exists` });
        continue;
      }
      const patch: Partial<RoomRow> = {};
      if (values.floor !== undefined && values.floor !== current.floor) patch.floor = values.floor;
      if (values.roomType !== undefined && values.roomType !== current.room_type) patch.room_type = values.roomType;
      if (values.status !== undefined && values.status !== current.status) patch.status = values.status;
      if (values.occupied !== undefined && values.occupied !== Boolean(current.occupied)) {
        if (!values.occupied && withGuest.has(current.id)) {
          errors.push({ line, message: `Room ${values.number} has a guest checked in. Check the guest out instead of marking it vacant` });
          continue;
        }
        patch.occupied = values.occupied;
      }
      if (values.notes !== undefined && values.notes !== current.notes) patch.notes = values.notes;
      if (Object.keys(patch).length) updates.push({ id: current.id, patch: { ...patch, updated_at: now } });
      else unchanged++;
    }

    errors.sort((a, b) => a.line - b.line);
    if (errors.length || options.dryRun) return result(data.length, inserts.length, updates.length, unchanged);

    await db.transaction(async (trx) => {
      for (let i = 0; i < inserts.length; i += 200) await trx('rooms').insert(inserts.slice(i, i + 200));
      const repo = new RoomRepository(trx);
      for (const u of updates) await repo.update(u.id, u.patch);
      await auditService.record(
        actor.ctx,
        { action: 'room.import', entityType: 'hotel', entityId: hotelId, metadata: { rows: data.length, created: inserts.length, updated: updates.length, unchanged, mode: options.mode } },
        trx,
      );
    });
    if (inserts.length || updates.length) eventBus.emit('device.config_changed', { hotelId });
    return result(data.length, inserts.length, updates.length, unchanged, true);
  }

  async export(scope: HotelScope, hotelId: string): Promise<string> {
    await this.assertHotel(scope, hotelId);
    const rows = (await db<RoomRow>('rooms').where({ hotel_id: hotelId }).orderBy('number')) as RoomRow[];
    const lines = [ROOM_EXPORT_COLUMNS.join(',')];
    for (const r of rows) lines.push([r.number, r.floor, r.room_type, r.status, r.occupied ? 'yes' : 'no', r.notes].map(csvCell).join(','));
    return lines.join('\r\n') + '\r\n';
  }
}

export const roomImportService = new RoomImportService();
