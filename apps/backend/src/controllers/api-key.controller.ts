import type { Request, Response } from 'express';
import { z } from 'zod';
import { API_KEY_EXPIRY_DAYS, API_KEY_NAME_MAX, ALL_PERMISSION_KEYS, type PermissionKey } from '@hle/shared';
import { apiKeyService } from '../services/api-key.service.js';
import { parse } from '../utils/validation.js';
import { actorOf } from './user.controller.js';

const keySchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(API_KEY_NAME_MAX),
  permissions: z.array(z.enum(ALL_PERMISSION_KEYS as [PermissionKey, ...PermissionKey[]])).min(1, 'Choose at least one permission').max(ALL_PERMISSION_KEYS.length),
  allHotels: z.boolean(),
  hotelIds: z.array(z.uuid()).max(1000),
  expiresInDays: z.union([z.literal(API_KEY_EXPIRY_DAYS[0]), ...API_KEY_EXPIRY_DAYS.slice(1).map((d) => z.literal(d))]).nullable(),
}).strict();
const idParam = z.object({ id: z.uuid() });

export const apiKeyController = {
  async list(_req: Request, res: Response) {
    res.json(await apiKeyService.list());
  },
  async create(req: Request, res: Response) {
    res.status(201).json(await apiKeyService.create(actorOf(req), parse(keySchema, req.body)));
  },
  async revoke(req: Request, res: Response) {
    res.json(await apiKeyService.revoke(actorOf(req), parse(idParam, req.params).id));
  },
};
