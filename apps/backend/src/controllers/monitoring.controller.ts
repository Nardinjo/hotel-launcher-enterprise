import type { Request, Response } from 'express';
import { z } from 'zod';
import { ALERT_RULE_META, ALERT_RULE_TYPES, ALERT_SEVERITIES, NOTIFICATION_CHANNEL_KINDS, type AlertRuleType } from '@hle/shared';
import { monitoringService } from '../services/monitoring.service.js';
import { notificationService } from '../services/notification.service.js';
import { parse } from '../utils/validation.js';
import { actorOf } from './user.controller.js';

const ruleSchema = (type: AlertRuleType) =>
  z.object({
    enabled: z.boolean(),
    severity: z.enum(ALERT_SEVERITIES),
    threshold: z.number().min(ALERT_RULE_META[type].min, `Use at least ${ALERT_RULE_META[type].min}`).max(ALERT_RULE_META[type].max, `Use at most ${ALERT_RULE_META[type].max}`),
  }).strict();
const fullRules = z.object(Object.fromEntries(ALERT_RULE_TYPES.map((t) => [t, ruleSchema(t)])) as { [K in AlertRuleType]: ReturnType<typeof ruleSchema> }).strict();
const partialRules = fullRules.partial();

const maintenanceSchema = z.object({
  hotelId: z.uuid(),
  startsAt: z.iso.datetime({ offset: true }),
  endsAt: z.iso.datetime({ offset: true }),
  reason: z.string().trim().max(300).default(''),
}).strict();

const channelSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(120),
  kind: z.enum(NOTIFICATION_CHANNEL_KINDS),
  url: z.url({ protocol: /^https?$/, message: 'Enter an http:// or https:// URL' }).max(2000).nullable().optional(),
  emails: z.array(z.email('Enter valid email addresses').max(254)).max(20).optional(),
  minSeverity: z.enum(ALERT_SEVERITIES),
  hotelIds: z.array(z.uuid()).max(1000),
  notifyResolved: z.boolean(),
  enabled: z.boolean(),
}).strict();

const overviewQuery = z.object({ days: z.coerce.number().int().min(1).max(90).default(14), hotelId: z.uuid().optional() });
const hotelQuery = z.object({ hotelId: z.uuid().optional() });
const deliveriesQuery = z.object({ channelId: z.uuid().optional(), limit: z.coerce.number().int().min(1).max(500).default(100) });
const idParam = z.object({ id: z.uuid() });
const hotelParam = z.object({ hotelId: z.uuid() });

export const monitoringController = {
  async overview(req: Request, res: Response) {
    const q = parse(overviewQuery, req.query);
    res.json(await monitoringService.overview(actorOf(req).hotelScope, q.days, q.hotelId));
  },
  async rules(req: Request, res: Response) {
    res.json(await monitoringService.rules(actorOf(req).hotelScope));
  },
  async setDefaults(req: Request, res: Response) {
    res.json(await monitoringService.setDefaults(actorOf(req), parse(fullRules, req.body)));
  },
  async setHotelRules(req: Request, res: Response) {
    res.json(await monitoringService.setHotelRules(actorOf(req), parse(hotelParam, req.params).hotelId, parse(partialRules, req.body)));
  },
  async maintenance(req: Request, res: Response) {
    res.json(await monitoringService.maintenance(actorOf(req).hotelScope, parse(hotelQuery, req.query).hotelId));
  },
  async createMaintenance(req: Request, res: Response) {
    res.status(201).json(await monitoringService.createMaintenance(actorOf(req), parse(maintenanceSchema, req.body)));
  },
  async endMaintenance(req: Request, res: Response) {
    await monitoringService.endMaintenance(actorOf(req), parse(idParam, req.params).id);
    res.status(204).end();
  },
  notificationSettings(_req: Request, res: Response) {
    res.json(notificationService.settings());
  },
  async channels(req: Request, res: Response) {
    res.json(await notificationService.list(actorOf(req).hotelScope));
  },
  async createChannel(req: Request, res: Response) {
    res.status(201).json(await notificationService.create(actorOf(req), parse(channelSchema, req.body)));
  },
  async updateChannel(req: Request, res: Response) {
    res.json(await notificationService.update(actorOf(req), parse(idParam, req.params).id, parse(channelSchema, req.body)));
  },
  async deleteChannel(req: Request, res: Response) {
    await notificationService.remove(actorOf(req), parse(idParam, req.params).id);
    res.status(204).end();
  },
  async testChannel(req: Request, res: Response) {
    res.json(await notificationService.test(actorOf(req), parse(idParam, req.params).id));
  },
  async rotateSecret(req: Request, res: Response) {
    res.json(await notificationService.rotateSecret(actorOf(req), parse(idParam, req.params).id));
  },
  async deliveries(req: Request, res: Response) {
    const q = parse(deliveriesQuery, req.query);
    res.json(await notificationService.deliveries(actorOf(req).hotelScope, q.limit, q.channelId));
  },
};
