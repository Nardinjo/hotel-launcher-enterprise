import type { Request, Response } from 'express';
import { z } from 'zod';
import { AUDIT_RETENTION_MIN_DAYS, PLATFORM_NAME_MAX, SETTING_LIMITS } from '@hle/shared';
import { settingsService } from '../services/settings.service.js';
import { parse } from '../utils/validation.js';
import { actorOf } from './user.controller.js';

const ranged = (key: keyof typeof SETTING_LIMITS) =>
  z.number().int().min(SETTING_LIMITS[key].min, `At least ${SETTING_LIMITS[key].min}`).max(SETTING_LIMITS[key].max, `At most ${SETTING_LIMITS[key].max}`);

const settingsSchema = z
  .object({
    platformName: z.string().trim().min(1, 'Enter a name').max(PLATFORM_NAME_MAX),
    supportEmail: z.union([z.literal(''), z.email('Enter an email address').max(254)]),
    supportPhone: z.string().trim().max(40).regex(/^[0-9+()\-.\s]*$/, 'Use digits, spaces and + ( ) - .'),
    passwordMinLength: ranged('passwordMinLength'),
    requireTwoFactor: z.boolean(),
    sessionDays: ranged('sessionDays'),
    maxFailedLogins: ranged('maxFailedLogins'),
    lockoutMinutes: ranged('lockoutMinutes'),
    auditRetentionDays: ranged('auditRetentionDays').refine((d) => d === 0 || d >= AUDIT_RETENTION_MIN_DAYS, `Keep the audit log for ever (0) or at least ${AUDIT_RETENTION_MIN_DAYS} days`),
    deviceEventRetentionDays: ranged('deviceEventRetentionDays'),
    usageRetentionDays: ranged('usageRetentionDays'),
    dailyBackup: z.boolean(),
    backupHourUtc: ranged('backupHourUtc'),
    backupsToKeep: ranged('backupsToKeep'),
  })
  .partial()
  .strict();

export const settingsController = {
  async get(_req: Request, res: Response) {
    res.json(await settingsService.get());
  },
  async update(req: Request, res: Response) {
    res.json(await settingsService.update(actorOf(req), parse(settingsSchema, req.body)));
  },
  async publicSettings(_req: Request, res: Response) {
    res.json(await settingsService.publicSettings());
  },
};
