import type { Request, Response } from 'express';
import { z } from 'zod';
import type { AuditLogEntry } from '@hle/shared';
import { AUDIT_SORT_COLUMNS } from '../repositories/audit-log.repository.js';
import { auditService } from '../services/audit.service.js';
import { listQuerySchema } from '../utils/pagination.js';
import { parse } from '../utils/validation.js';

const sortKeys = Object.keys(AUDIT_SORT_COLUMNS) as [keyof typeof AUDIT_SORT_COLUMNS, ...(keyof typeof AUDIT_SORT_COLUMNS)[]];

const filterSchema = z.object({
  actorId: z.uuid().optional(),
  action: z.string().max(96).optional(),
  entityType: z.string().max(64).optional(),
  entityId: z.string().max(64).optional(),
  outcome: z.enum(['success', 'failure']).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  search: z.string().trim().max(200).optional(),
});

const listSchema = listQuerySchema(sortKeys, 'occurredAt').extend(filterSchema.shape).extend({ order: z.enum(['asc', 'desc']).default('desc') });
const exportSchema = filterSchema.extend({ format: z.enum(['csv', 'json']).default('csv') });

const normalizeDates = <T extends { from?: string; to?: string }>(f: T): T => ({
  ...f,
  from: f.from ? new Date(f.from).toISOString() : undefined,
  to: f.to ? new Date(f.to).toISOString() : undefined,
});

/** Quotes a CSV cell and neutralises spreadsheet formula injection. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let s = typeof value === 'string' ? value : JSON.stringify(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

const CSV_COLUMNS: (keyof AuditLogEntry)[] = ['occurredAt', 'actorEmail', 'actorId', 'action', 'outcome', 'entityType', 'entityId', 'ipAddress', 'userAgent', 'requestId', 'metadata'];

export const auditController = {
  async list(req: Request, res: Response) {
    const q = parse(listSchema, req.query);
    const { page, pageSize, sort, order, ...filter } = q;
    res.json(await auditService.list(normalizeDates(filter), { page, pageSize }, sort, order));
  },

  async actions(_req: Request, res: Response) {
    res.json({ data: await auditService.distinctActions() });
  },

  async export(req: Request, res: Response) {
    const { format, ...filter } = parse(exportSchema, req.query);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    await auditService.record(req.ctx, { action: 'audit.export', metadata: { format, filter } });
    res.setHeader('Content-Disposition', `attachment; filename="audit-log-${stamp}.${format}"`);
    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.write(`${CSV_COLUMNS.join(',')}\n`);
      for await (const batch of auditService.export(normalizeDates(filter))) {
        res.write(batch.map((e) => CSV_COLUMNS.map((c) => csvCell(e[c])).join(',')).join('\n') + '\n');
      }
    } else {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.write('[');
      let first = true;
      for await (const batch of auditService.export(normalizeDates(filter))) {
        for (const e of batch) {
          res.write((first ? '' : ',') + JSON.stringify(e));
          first = false;
        }
      }
      res.write(']');
    }
    res.end();
  },
};
