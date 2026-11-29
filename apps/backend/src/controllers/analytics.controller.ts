import type { Request, Response } from 'express';
import { z } from 'zod';
import { ANALYTICS_DATE_PATTERN, ANALYTICS_EXPORTS, USAGE_BATCH_MAX, USAGE_KINDS, USAGE_SESSION_MAX_SECONDS } from '@hle/shared';
import { analyticsService } from '../services/analytics.service.js';
import { auditService } from '../services/audit.service.js';
import { csvCell } from '../utils/csv.js';
import { parse } from '../utils/validation.js';
import { actorOf } from './user.controller.js';

const day = z.string().regex(ANALYTICS_DATE_PATTERN, 'Use YYYY-MM-DD').refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)), 'Not a date');
const reportSchema = z.object({ hotelId: z.uuid().optional(), from: day, to: day });
const exportSchema = reportSchema.extend({ report: z.enum(ANALYTICS_EXPORTS) });
const uploadSchema = z.object({
  events: z.array(
    z.object({
      id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'Use letters, digits, - and _'),
      kind: z.enum(USAGE_KINDS),
      subject: z.string().trim().min(1).max(200),
      label: z.string().trim().max(200),
      startedAt: z.iso.datetime({ offset: true }),
      seconds: z.number().int().min(0).max(USAGE_SESSION_MAX_SECONDS),
    }).strict(),
  ).max(USAGE_BATCH_MAX),
}).strict();

export const analyticsController = {
  async report(req: Request, res: Response) {
    res.json(await analyticsService.report(actorOf(req).hotelScope, parse(reportSchema, req.query)));
  },
  async export(req: Request, res: Response) {
    const { report, ...params } = parse(exportSchema, req.query);
    const rows = await analyticsService.export(actorOf(req).hotelScope, params, report);
    await auditService.record(req.ctx, { action: 'analytics.export', entityType: 'hotel', entityId: params.hotelId, metadata: { report, from: params.from, to: params.to } });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${report}-${params.from}-to-${params.to}.csv"`);
    res.send(rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n');
  },
  async deviceUpload(req: Request, res: Response) {
    res.json(await analyticsService.ingest(req.deviceId!, parse(uploadSchema, req.body).events));
  },
};
