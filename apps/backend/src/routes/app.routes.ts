import { Router } from 'express';
import { APK_MAX_BYTES, APP_ICON_MAX_BYTES } from '@hle/shared';
import { appController } from '../controllers/app.controller.js';
import { requirePermission } from '../middleware/auth.js';
import { singleFile } from '../middleware/upload.js';
import { APK_UPLOAD_DIR } from '../services/app-storage.js';
import { IMAGE_MIME_TYPES } from '../services/media.service.js';

// APKs arrive as application/vnd.android.package-archive or application/octet-stream depending on
// the browser, so the service checks the content. They are large, so they are streamed to disk.
export const appRouter = Router();
appRouter.get('/', requirePermission('apps.read'), appController.list);
appRouter.post('/', requirePermission('apps.manage'), appController.create);
appRouter.post('/upload', requirePermission('apps.manage'), singleFile('apk', APK_MAX_BYTES, undefined, { diskDir: APK_UPLOAD_DIR }), appController.upload);
appRouter.get('/:id', requirePermission('apps.read'), appController.get);
appRouter.patch('/:id', requirePermission('apps.manage'), appController.update);
appRouter.delete('/:id', requirePermission('apps.manage'), appController.remove);
appRouter.post('/:id/icon', requirePermission('apps.manage'), singleFile('icon', APP_ICON_MAX_BYTES, IMAGE_MIME_TYPES), appController.setIcon);
appRouter.delete('/:id/releases/:releaseId', requirePermission('apps.manage'), appController.removeRelease);
appRouter.put('/:id/hotels', requirePermission('apps.manage'), appController.setHotels);
appRouter.get('/:id/installs', requirePermission('apps.read'), appController.installs);
