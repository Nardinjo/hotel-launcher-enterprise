import type { Request, Response } from 'express';
import { z } from 'zod';
import { alertService } from '../services/alert.service.js';
import { dashboardService } from '../services/dashboard.service.js';
import { realtimeStats } from '../realtime/stats.js';
import { parse } from '../utils/validation.js';
import { actorOf } from './user.controller.js';

const trendSchema = z.object({ hours: z.coerce.number().int().min(1).max(24 * 30).default(24) });
const alertList = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
  status: z.enum(['open', 'acknowledged', 'resolved', 'active']).optional(),
  severity: z.enum(['info', 'warning', 'critical']).optional(),
  hotelId: z.uuid().optional(),
  deviceId: z.uuid().optional(),
});
const idSchema = z.object({ id: z.uuid() });

export const dashboardController = {
  async summary(req: Request, res: Response) {
    res.json(await dashboardService.summary(actorOf(req).hotelScope));
  },
  async trends(req: Request, res: Response) {
    res.json({ data: await dashboardService.trends(actorOf(req).hotelScope, parse(trendSchema, req.query).hours) });
  },
  async breakdowns(req: Request, res: Response) {
    const scope = actorOf(req).hotelScope;
    const [brands, launcherVersions, androidVersions] = await Promise.all([
      dashboardService.brands(scope),
      dashboardService.launcherVersions(scope),
      dashboardService.androidVersions(scope),
    ]);
    res.json({ brands, launcherVersions, androidVersions });
  },
  async system(_req: Request, res: Response) {
    res.json(await dashboardService.systemHealth(realtimeStats.snapshot()));
  },
};

export const alertController = {
  async list(req: Request, res: Response) {
    const { page, pageSize, ...filter } = parse(alertList, req.query);
    res.json(await alertService.list(actorOf(req).hotelScope, filter, { page, pageSize }));
  },
  async acknowledge(req: Request, res: Response) {
    const actor = actorOf(req);
    res.json(await alertService.acknowledge(actor.ctx, actor.hotelScope, parse(idSchema, req.params).id));
  },
  async resolve(req: Request, res: Response) {
    const actor = actorOf(req);
    res.json(await alertService.resolve(actor.ctx, actor.hotelScope, parse(idSchema, req.params).id));
  },
};
