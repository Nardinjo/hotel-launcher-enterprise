import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { APP_CATEGORIES, APP_INSTALL_STATES, PACKAGE_NAME_PATTERN } from '@hle/shared';
import { appService } from '../services/app.service.js';
import { Errors } from '../utils/errors.js';
import { parse } from '../utils/validation.js';
import { actorOf } from './user.controller.js';

const label = z.string().trim().min(1, 'Enter a name').max(120);
const description = z.string().trim().max(500);
const category = z.enum(APP_CATEGORIES);
const packageName = z.string().trim().max(255).regex(PACKAGE_NAME_PATTERN, 'Use a package name like com.example.app');

const createSchema = z.object({ packageName, label, description: description.optional(), category: category.optional() }).strict();
const updateSchema = z.object({ label: label.optional(), description: description.optional(), category: category.optional() }).strict();
const uploadSchema = z.object({ notes: z.string().trim().max(500).default('') });
const hotelsSchema = z.object({
  hotels: z.array(z.object({ hotelId: z.uuid(), releaseId: z.uuid().nullable(), showOnHome: z.boolean() }).strict()).max(1000),
}).strict();
const orderSchema = z.object({ appIds: z.array(z.uuid()).max(500) }).strict();
const reportSchema = z.object({
  apps: z.array(z.object({
    packageName,
    // TVs leave out nulls, so a missing version means "not installed".
    versionCode: z.number().int().min(0).max(2_147_483_647).nullable().default(null),
    versionName: z.string().max(200).nullable().default(null),
    state: z.enum(APP_INSTALL_STATES),
    error: z.string().max(2000).nullable().optional(),
  })).max(500),
});
const idParam = z.object({ id: z.uuid() });
const releaseParam = z.object({ id: z.uuid(), releaseId: z.uuid() });
const hotelParam = z.object({ hotelId: z.uuid() });
const installsQuery = z.object({ hotelId: z.uuid().optional() });

export const appController = {
  async list(req: Request, res: Response) {
    res.json(await appService.list(actorOf(req).hotelScope));
  },
  async get(req: Request, res: Response) {
    res.json(await appService.get(actorOf(req).hotelScope, parse(idParam, req.params).id));
  },
  async create(req: Request, res: Response) {
    res.status(201).json(await appService.create(actorOf(req), parse(createSchema, req.body)));
  },
  async upload(req: Request, res: Response) {
    const notes = parse(uploadSchema, req.body ?? {}).notes;
    res.status(201).json(await appService.uploadApk(actorOf(req), req.file!.path, notes));
  },
  async update(req: Request, res: Response) {
    res.json(await appService.update(actorOf(req), parse(idParam, req.params).id, parse(updateSchema, req.body)));
  },
  async remove(req: Request, res: Response) {
    await appService.delete(actorOf(req), parse(idParam, req.params).id);
    res.status(204).end();
  },
  async setIcon(req: Request, res: Response) {
    res.json(await appService.setIcon(actorOf(req), parse(idParam, req.params).id, req.file!.buffer));
  },
  async removeRelease(req: Request, res: Response) {
    const p = parse(releaseParam, req.params);
    res.json(await appService.deleteRelease(actorOf(req), p.id, p.releaseId));
  },
  async setHotels(req: Request, res: Response) {
    res.json(await appService.setHotels(actorOf(req), parse(idParam, req.params).id, parse(hotelsSchema, req.body).hotels));
  },
  async installs(req: Request, res: Response) {
    res.json(await appService.installs(actorOf(req).hotelScope, parse(idParam, req.params).id, parse(installsQuery, req.query).hotelId));
  },
  async hotelApps(req: Request, res: Response) {
    res.json(await appService.hotelApps(actorOf(req).hotelScope, parse(hotelParam, req.params).hotelId));
  },
  async setOrder(req: Request, res: Response) {
    res.json(await appService.setOrder(actorOf(req), parse(hotelParam, req.params).hotelId, parse(orderSchema, req.body).appIds));
  },
  async deviceReport(req: Request, res: Response) {
    await appService.report(req.deviceId!, parse(reportSchema, req.body));
    res.status(204).end();
  },
  async deviceDownload(req: Request, res: Response, next: NextFunction) {
    const file = await appService.deviceDownload(req.deviceId!, parse(z.object({ releaseId: z.uuid() }), req.params).releaseId);
    res.sendFile(
      file.path,
      { headers: { 'Content-Type': 'application/vnd.android.package-archive', 'Content-Disposition': `attachment; filename="${file.fileName}"`, 'X-Checksum-Sha256': file.sha256 } },
      (err) => {
        if (err && !res.headersSent) next((err as NodeJS.ErrnoException).code === 'ENOENT' ? Errors.notFound('Release file') : err);
      },
    );
  },
};
