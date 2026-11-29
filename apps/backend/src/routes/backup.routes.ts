import path from 'node:path';
import { Router } from 'express';
import { BACKUP_UPLOAD_MAX_BYTES } from '@hle/shared';
import { env } from '../config/env.js';
import { backupController } from '../controllers/backup.controller.js';
import { requirePermission } from '../middleware/auth.js';
import { singleFile } from '../middleware/upload.js';

// Uploads land next to the backups and are moved into place, or deleted, once checked.
const uploadDir = path.join(path.resolve(env.BACKUP_DIR), 'incoming');

export const backupRouter = Router();
backupRouter.get('/', requirePermission('backups.manage'), backupController.list);
backupRouter.post('/', requirePermission('backups.manage'), backupController.create);
backupRouter.post('/upload', requirePermission('backups.manage'), singleFile('backup', BACKUP_UPLOAD_MAX_BYTES, undefined, { diskDir: uploadDir }), backupController.upload);
backupRouter.get('/:id/download', requirePermission('backups.manage'), backupController.download);
backupRouter.delete('/:id', requirePermission('backups.manage'), backupController.remove);
// Replacing all data is a maintenance operation as well as a backup one.
backupRouter.post('/:id/restore', requirePermission('backups.manage', 'system.maintenance'), backupController.restore);
