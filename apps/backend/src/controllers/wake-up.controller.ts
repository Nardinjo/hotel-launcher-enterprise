import type { Request, Response } from 'express';
import { z } from 'zod';
import type { WakeUpAlarmInput } from '@hle/shared';
import { wakeUpService } from '../services/wake-up.service.js';
import { parse } from '../utils/validation.js';
import { actorOf } from './user.controller.js';

const hotelParams = z.object({ hotelId: z.uuid() });
const roomParams = z.object({ hotelId: z.uuid(), roomId: z.uuid() });
const alarmInput = z
  .object({
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 07:30'),
    repeatDaily: z.boolean().default(false),
  })
  .strict() satisfies z.ZodType<WakeUpAlarmInput, unknown>;
const rangInput = z.object({ alarmId: z.uuid() }).strict();

export const wakeUpController = {
  async list(req: Request, res: Response) {
    res.json(await wakeUpService.list(actorOf(req).hotelScope, parse(hotelParams, req.params).hotelId));
  },
  async set(req: Request, res: Response) {
    const p = parse(roomParams, req.params);
    res.json(await wakeUpService.setForRoom(actorOf(req), p.hotelId, p.roomId, parse(alarmInput, req.body)));
  },
  async clear(req: Request, res: Response) {
    const p = parse(roomParams, req.params);
    await wakeUpService.clearForRoom(actorOf(req), p.hotelId, p.roomId);
    res.status(204).end();
  },

  // ---- TVs ----

  async deviceSet(req: Request, res: Response) {
    res.json(await wakeUpService.setFromDevice(req.device!, parse(alarmInput, req.body)));
  },
  async deviceClear(req: Request, res: Response) {
    await wakeUpService.clearFromDevice(req.device!);
    res.status(204).end();
  },
  async deviceRang(req: Request, res: Response) {
    await wakeUpService.rang(req.device!, parse(rangInput, req.body).alarmId);
    res.status(204).end();
  },
};
