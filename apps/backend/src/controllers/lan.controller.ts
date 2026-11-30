import type { Request, Response } from 'express';
import { z } from 'zod';
import { LAN_INSTALL_STATES, isPrivateIpv4 } from '@hle/shared';
import { lanService } from '../services/lan.service.js';
import { parse } from '../utils/validation.js';
import { actorOf } from './user.controller.js';

const ip = z.string().trim().refine(isPrivateIpv4, 'Use an address on the hotel network, such as 192.168.1.101');
const reportSchema = z
  .object({
    scan: z.object({ ownIp: ip, ips: z.array(ip).max(1024) }).strict().optional(),
    install: z.object({ ip, state: z.enum(LAN_INSTALL_STATES), message: z.string().max(500).nullable().optional() }).strict().optional(),
  })
  .strict();

export const lanController = {
  /** A TV reports a scan of its network or a step of an install it runs. */
  async deviceReport(req: Request, res: Response) {
    lanService.report(req.deviceId!, parse(reportSchema, req.body));
    res.status(204).end();
  },
  async status(req: Request, res: Response) {
    res.json(await lanService.status(actorOf(req).hotelScope, parse(z.object({ id: z.uuid() }), req.params).id));
  },
};
