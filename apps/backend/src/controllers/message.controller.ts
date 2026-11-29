import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  MESSAGE_AUDIENCES,
  MESSAGE_BODY_MAX,
  MESSAGE_EXPIRY_MINUTES,
  MESSAGE_KINDS,
  MESSAGE_LANGUAGE_PATTERN,
  MESSAGE_TARGETS_MAX,
  MESSAGE_TITLE_MAX,
  type MessageStatus,
} from '@hle/shared';
import { messageService } from '../services/message.service.js';
import { pageQuerySchema } from '../utils/pagination.js';
import { parse } from '../utils/validation.js';
import { actorOf } from './user.controller.js';

const text = z.object({
  title: z.string().trim().min(1, 'Enter a title').max(MESSAGE_TITLE_MAX),
  body: z.string().trim().min(1, 'Enter the message').max(MESSAGE_BODY_MAX),
}).strict();
const contentSchema = text.extend({
  kind: z.enum(MESSAGE_KINDS),
  translations: z.record(z.string().regex(MESSAGE_LANGUAGE_PATTERN, 'Use language codes such as fr or en-GB'), text)
    .refine((t) => Object.keys(t).length <= 20, 'At most 20 translations'),
});
const messageSchema = contentSchema.extend({
  hotelId: z.uuid(),
  audience: z.enum(MESSAGE_AUDIENCES),
  roomIds: z.array(z.uuid()).max(MESSAGE_TARGETS_MAX),
  floors: z.array(z.string().trim().min(1).max(32)).max(MESSAGE_TARGETS_MAX),
  sendAt: z.iso.datetime({ offset: true }).nullable(),
  expiresInMinutes: z.number().int().min(MESSAGE_EXPIRY_MINUTES.min).max(MESSAGE_EXPIRY_MINUTES.max),
}).strict();
const templateSchema = contentSchema.extend({ name: z.string().trim().min(1, 'Enter a name').max(120) }).strict();
const STATUSES = ['scheduled', 'sent', 'expired', 'withdrawn'] as const satisfies readonly MessageStatus[];
const listSchema = pageQuerySchema.extend({ hotelId: z.uuid().optional(), status: z.enum(STATUSES).optional() });
const idParam = z.object({ id: z.uuid() });

export const messageController = {
  async list(req: Request, res: Response) {
    const { page, pageSize, ...filter } = parse(listSchema, req.query);
    res.json(await messageService.list(actorOf(req).hotelScope, filter, { page, pageSize }));
  },
  async get(req: Request, res: Response) {
    res.json(await messageService.get(actorOf(req).hotelScope, parse(idParam, req.params).id));
  },
  async recipients(req: Request, res: Response) {
    res.json(await messageService.recipients(actorOf(req).hotelScope, parse(idParam, req.params).id));
  },
  async create(req: Request, res: Response) {
    res.status(201).json(await messageService.create(actorOf(req), parse(messageSchema, req.body)));
  },
  async withdraw(req: Request, res: Response) {
    res.json(await messageService.withdraw(actorOf(req), parse(idParam, req.params).id));
  },

  async listTemplates(_req: Request, res: Response) {
    res.json(await messageService.listTemplates());
  },
  async createTemplate(req: Request, res: Response) {
    res.status(201).json(await messageService.createTemplate(actorOf(req), parse(templateSchema, req.body)));
  },
  async updateTemplate(req: Request, res: Response) {
    res.json(await messageService.updateTemplate(actorOf(req), parse(idParam, req.params).id, parse(templateSchema, req.body)));
  },
  async deleteTemplate(req: Request, res: Response) {
    await messageService.deleteTemplate(actorOf(req), parse(idParam, req.params).id);
    res.status(204).end();
  },

  async deviceRead(req: Request, res: Response) {
    await messageService.markRead(req.deviceId!, parse(idParam, req.params).id);
    res.status(204).end();
  },
};
