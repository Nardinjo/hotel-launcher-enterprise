import type { Request, Response } from 'express';
import { z } from 'zod';
import { requireAuthenticated } from '../middleware/auth.js';
import { USER_SORT_COLUMNS } from '../repositories/user.repository.js';
import { userService, type Actor } from '../services/user.service.js';
import { listQuerySchema } from '../utils/pagination.js';
import { parse } from '../utils/validation.js';

const sortKeys = Object.keys(USER_SORT_COLUMNS) as [keyof typeof USER_SORT_COLUMNS, ...(keyof typeof USER_SORT_COLUMNS)[]];

const listSchema = listQuerySchema(sortKeys, 'fullName').extend({
  status: z.enum(['active', 'disabled', 'locked']).optional(),
  roleId: z.uuid().optional(),
});

const idSchema = z.object({ id: z.uuid() });

const createSchema = z.object({
  email: z.email().max(254),
  fullName: z.string().trim().min(1).max(120),
  password: z.string().min(1).max(256),
  roleIds: z.array(z.uuid()).max(50).default([]),
  mustChangePassword: z.boolean().optional(),
  allHotels: z.boolean().optional(),
  hotelIds: z.array(z.uuid()).max(1000).optional(),
});

const updateSchema = z
  .object({
    email: z.email().max(254).optional(),
    fullName: z.string().trim().min(1).max(120).optional(),
    status: z.enum(['active', 'disabled']).optional(),
    roleIds: z.array(z.uuid()).max(50).optional(),
    allHotels: z.boolean().optional(),
    hotelIds: z.array(z.uuid()).max(1000).optional(),
  })
  .strict();

const resetPasswordSchema = z.object({
  password: z.string().min(1).max(256),
  mustChangePassword: z.boolean().default(true),
});

export function actorOf(req: Request): Actor {
  const auth = requireAuthenticated(req);
  return { ctx: { ...req.ctx, actorId: auth.user.id }, permissions: auth.permissions, hotelScope: auth.hotelScope };
}

export const userController = {
  async list(req: Request, res: Response) {
    const q = parse(listSchema, req.query);
    res.json(await userService.list({ search: q.search, status: q.status, roleId: q.roleId }, q, q.sort, q.order));
  },

  async get(req: Request, res: Response) {
    res.json(await userService.get(parse(idSchema, req.params).id));
  },

  async create(req: Request, res: Response) {
    res.status(201).json(await userService.create(actorOf(req), parse(createSchema, req.body)));
  },

  async update(req: Request, res: Response) {
    res.json(await userService.update(actorOf(req), parse(idSchema, req.params).id, parse(updateSchema, req.body)));
  },

  async remove(req: Request, res: Response) {
    await userService.delete(actorOf(req), parse(idSchema, req.params).id);
    res.status(204).end();
  },

  async resetPassword(req: Request, res: Response) {
    const body = parse(resetPasswordSchema, req.body);
    await userService.resetPassword(actorOf(req), parse(idSchema, req.params).id, body.password, body.mustChangePassword);
    res.status(204).end();
  },

  async resetTwoFactor(req: Request, res: Response) {
    res.json(await userService.resetTwoFactor(actorOf(req), parse(idSchema, req.params).id));
  },

  async unlock(req: Request, res: Response) {
    res.json(await userService.unlock(actorOf(req), parse(idSchema, req.params).id));
  },

  async revokeSessions(req: Request, res: Response) {
    res.json({ revoked: await userService.revokeAllSessions(actorOf(req), parse(idSchema, req.params).id) });
  },
};
