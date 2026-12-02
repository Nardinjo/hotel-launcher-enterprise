import type { Request, Response } from 'express';
import { z } from 'zod';
import { pairingService } from '../services/pairing.service.js';
import { AppError } from '../utils/errors.js';
import { parse } from '../utils/validation.js';
import { registrationSchema } from './device.controller.js';
import { actorOf } from './user.controller.js';

/** `ipAddress` is the TV's own (local network) address; the address the request came from is used without it. */
const localIpSchema = z.string().trim().max(64).regex(/^[0-9a-fA-F.:]+$/);
const announceSchema = registrationSchema.omit({ enrollmentCode: true }).extend({ ipAddress: localIpSchema.optional() });
/** A waiting TV sends its current local address with each poll, as it may have changed. */
const statusQuerySchema = z.object({ ipAddress: localIpSchema.optional() });
const idSchema = z.object({ id: z.uuid() });
const claimSchema = z
  .object({
    hotelId: z.uuid(),
    roomId: z.uuid().nullable().optional(),
    name: z.string().trim().max(120).optional(),
  })
  .strict();

/** `Authorization: Pending <pendingId>:<secret>`, sent by a TV waiting to be added. */
export function pendingCredentials(req: Request): { id: string; secret: string } | null {
  const match = /^Pending ([^:\s]+):(\S+)$/.exec(req.headers.authorization ?? '');
  return match ? { id: match[1]!, secret: match[2]! } : null;
}

export const pairingController = {
  /** Public: a new TV announces itself. */
  async announce(req: Request, res: Response) {
    res.status(201).json(await pairingService.announce(parse(announceSchema, req.body), req.ctx));
  },
  /** The waiting TV polls with the credentials it got when it announced itself. */
  async status(req: Request, res: Response) {
    const creds = pendingCredentials(req);
    if (!creds) throw new AppError(401, 'PAIRING_UNKNOWN', 'Pending TV credentials required');
    const query = statusQuerySchema.safeParse(req.query);
    const localIp = query.success ? query.data.ipAddress : undefined;
    res.set('Cache-Control', 'no-store').json(await pairingService.status(creds.id, creds.secret, req.ctx.ipAddress, localIp));
  },
  async list(req: Request, res: Response) {
    res.json({ data: await pairingService.list(req.ctx.ipAddress) });
  },
  async claim(req: Request, res: Response) {
    res.json(await pairingService.claim(actorOf(req), parse(idSchema, req.params).id, parse(claimSchema, req.body)));
  },
  async dismiss(req: Request, res: Response) {
    await pairingService.dismiss(actorOf(req), parse(idSchema, req.params).id);
    res.status(204).end();
  },
};
