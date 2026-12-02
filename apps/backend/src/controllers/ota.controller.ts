import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { DEVICE_TAG_PATTERN, OTA_DEVICE_STATES, TIME_OF_DAY_PATTERN } from '@hle/shared';
import { otaService } from '../services/ota.service.js';
import { sendApk } from '../utils/send-apk.js';
import { parse } from '../utils/validation.js';
import { actorOf } from './user.controller.js';

const time = z.string().regex(TIME_OF_DAY_PATTERN, 'Use a 24-hour time such as 02:00');
const campaignSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(120),
  buildId: z.uuid(),
  hotelIds: z.array(z.uuid()).min(1, 'Choose at least one hotel').max(1000),
  tags: z.array(z.string().trim().toLowerCase().regex(DEVICE_TAG_PATTERN, 'Tags use lower-case letters, digits and dashes (up to 40)')).max(20).default([]),
  rolloutPercent: z.number().int().min(1).max(100),
  windowStart: time,
  windowEnd: time,
  pauseAfterFailures: z.number().int().min(0).max(10_000).default(0),
}).strict();
const actionSchema = z.object({ action: z.enum(['start', 'pause', 'resume', 'cancel']) }).strict();
const notesSchema = z.object({ notes: z.string().trim().max(500) }).strict();
const uploadSchema = z.object({ notes: z.string().trim().max(500).default('') });
const devicesQuery = z.object({ state: z.enum(OTA_DEVICE_STATES).optional() });
const reportSchema = z.object({
  campaignId: z.uuid(),
  state: z.enum(['downloading', 'installing', 'updated', 'failed', 'needs_device_owner']),
  error: z.string().max(2000).nullable().optional(),
});
const idParam = z.object({ id: z.uuid() });

export const otaController = {
  async listBuilds(req: Request, res: Response) {
    res.json(await otaService.listBuilds(actorOf(req).hotelScope));
  },
  async uploadBuild(req: Request, res: Response) {
    const notes = parse(uploadSchema, req.body ?? {}).notes;
    res.status(201).json(await otaService.uploadBuild(actorOf(req), req.file!.path, notes));
  },
  async updateBuild(req: Request, res: Response) {
    res.json(await otaService.updateBuild(actorOf(req), parse(idParam, req.params).id, parse(notesSchema, req.body).notes));
  },
  async deleteBuild(req: Request, res: Response) {
    await otaService.deleteBuild(actorOf(req), parse(idParam, req.params).id);
    res.status(204).end();
  },
  async listCampaigns(req: Request, res: Response) {
    res.json(await otaService.listCampaigns(actorOf(req).hotelScope));
  },
  async getCampaign(req: Request, res: Response) {
    res.json(await otaService.getCampaign(actorOf(req).hotelScope, parse(idParam, req.params).id));
  },
  async createCampaign(req: Request, res: Response) {
    res.status(201).json(await otaService.createCampaign(actorOf(req), parse(campaignSchema, req.body)));
  },
  async updateCampaign(req: Request, res: Response) {
    res.json(await otaService.updateCampaign(actorOf(req), parse(idParam, req.params).id, parse(campaignSchema, req.body)));
  },
  async act(req: Request, res: Response) {
    res.json(await otaService.act(actorOf(req), parse(idParam, req.params).id, parse(actionSchema, req.body).action));
  },
  async installOnDevice(req: Request, res: Response) {
    const { buildId } = parse(z.object({ buildId: z.uuid() }).strict(), req.body);
    res.status(201).json(await otaService.installOnDevice(actorOf(req), parse(idParam, req.params).id, buildId));
  },
  async deleteCampaign(req: Request, res: Response) {
    await otaService.deleteCampaign(actorOf(req), parse(idParam, req.params).id);
    res.status(204).end();
  },
  async devices(req: Request, res: Response) {
    res.json(await otaService.devices(actorOf(req).hotelScope, parse(idParam, req.params).id, parse(devicesQuery, req.query).state));
  },
  async deviceReport(req: Request, res: Response) {
    await otaService.report(req.deviceId!, parse(reportSchema, req.body));
    res.status(204).end();
  },
  async deviceDownload(req: Request, res: Response, next: NextFunction) {
    sendApk(res, next, await otaService.deviceDownload(req.deviceId!, parse(z.object({ buildId: z.uuid() }), req.params).buildId));
  },
};
