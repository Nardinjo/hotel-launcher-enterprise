import type { Request, Response } from 'express';
import { z } from 'zod';
import { roleService } from '../services/role.service.js';
import { parse } from '../utils/validation.js';
import { actorOf } from './user.controller.js';

const idSchema = z.object({ id: z.uuid() });

const createSchema = z.object({
  key: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9_]{1,63}$/, 'Use 2-64 lowercase letters, digits or underscores, starting with a letter'),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional(),
  permissions: z.array(z.string()).max(500),
});

const updateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(500).optional(),
    permissions: z.array(z.string()).max(500).optional(),
  })
  .strict();

export const roleController = {
  async list(_req: Request, res: Response) {
    res.json({ data: await roleService.list() });
  },
  async get(req: Request, res: Response) {
    res.json(await roleService.get(parse(idSchema, req.params).id));
  },
  async create(req: Request, res: Response) {
    res.status(201).json(await roleService.create(actorOf(req), parse(createSchema, req.body)));
  },
  async update(req: Request, res: Response) {
    res.json(await roleService.update(actorOf(req), parse(idSchema, req.params).id, parse(updateSchema, req.body)));
  },
  async remove(req: Request, res: Response) {
    await roleService.delete(actorOf(req), parse(idSchema, req.params).id);
    res.status(204).end();
  },
  permissions(_req: Request, res: Response) {
    res.json({ data: roleService.permissionsCatalog() });
  },
};
