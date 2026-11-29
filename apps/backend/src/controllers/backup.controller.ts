import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { BACKUP_NOTE_MAX } from '@hle/shared';
import { backupService } from '../services/backup.service.js';
import { Errors } from '../utils/errors.js';
import { parse } from '../utils/validation.js';
import { actorOf } from './user.controller.js';

const idParam = z.object({ id: z.uuid() });
const noteSchema = z.object({ note: z.string().trim().max(BACKUP_NOTE_MAX).default('') });

export const backupController = {
  async list(_req: Request, res: Response) {
    res.json(await backupService.list());
  },
  async create(req: Request, res: Response) {
    res.status(201).json(await backupService.create(actorOf(req).ctx, 'manual', parse(noteSchema.strict(), req.body ?? {}).note));
  },
  async upload(req: Request, res: Response) {
    const { note } = parse(noteSchema, req.body ?? {});
    res.status(201).json(await backupService.upload(actorOf(req), req.file!.path, req.file!.originalname, note));
  },
  async download(req: Request, res: Response, next: NextFunction) {
    const file = await backupService.file(actorOf(req), parse(idParam, req.params).id);
    res.download(file.path, file.fileName, { headers: { 'Content-Type': 'application/gzip', 'Cache-Control': 'no-store' } }, (err) => {
      if (err && !res.headersSent) next((err as NodeJS.ErrnoException).code === 'ENOENT' ? Errors.notFound('Backup file') : err);
    });
  },
  async remove(req: Request, res: Response) {
    await backupService.remove(actorOf(req), parse(idParam, req.params).id);
    res.status(204).end();
  },
  async restore(req: Request, res: Response) {
    res.json(await backupService.restore(actorOf(req), parse(idParam, req.params).id));
  },
};
