import type { Request, Response } from 'express';
import { z } from 'zod';
import { assistService } from '../services/assist.service.js';
import { pageQuerySchema } from '../utils/pagination.js';
import { parse } from '../utils/validation.js';
import { actorOf } from './user.controller.js';

const startSchema = z.object({ deviceId: z.uuid() }).strict();
const listQuery = pageQuerySchema.extend({ deviceId: z.uuid().optional(), open: z.enum(['true', 'false']).optional() });
const idParam = z.object({ id: z.uuid() });

export const assistController = {
  async list(req: Request, res: Response) {
    const q = parse(listQuery, req.query);
    res.json(await assistService.list(actorOf(req).hotelScope, { deviceId: q.deviceId, open: q.open === 'true' }, { page: q.page, pageSize: q.pageSize }));
  },
  async start(req: Request, res: Response) {
    res.status(201).json(await assistService.start(actorOf(req), parse(startSchema, req.body).deviceId));
  },
  async screenshot(req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await assistService.screenshot(actorOf(req), parse(startSchema, req.body).deviceId));
  },
  async get(req: Request, res: Response) {
    res.json(await assistService.get(actorOf(req).hotelScope, parse(idParam, req.params).id));
  },
  async end(req: Request, res: Response) {
    res.json(await assistService.end(actorOf(req), parse(idParam, req.params).id));
  },
  async collectLogs(req: Request, res: Response) {
    res.json(await assistService.collectLogs(actorOf(req), parse(idParam, req.params).id));
  },
  async logs(req: Request, res: Response) {
    const { text, fileName } = await assistService.logs(actorOf(req).hotelScope, parse(idParam, req.params).id);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(text);
  },
};
