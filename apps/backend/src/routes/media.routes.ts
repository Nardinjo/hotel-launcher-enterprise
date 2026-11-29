import { Router } from 'express';
import { MEDIA_AUDIO_MIME_TYPES, MEDIA_IMAGE_MIME_TYPES, MEDIA_VIDEO_MAX_BYTES, MEDIA_VIDEO_MIME_TYPES } from '@hle/shared';
import { mediaController } from '../controllers/media.controller.js';
import { requirePermission } from '../middleware/auth.js';
import { singleFile } from '../middleware/upload.js';
import { MEDIA_UPLOAD_DIR } from '../services/media.service.js';

// Uploads stream to disk (videos can be large); the service checks the content and the image size limit.
export const mediaRouter = Router();
mediaRouter.get('/assets', requirePermission('media.read'), mediaController.listAssets);
mediaRouter.post(
  '/assets',
  requirePermission('media.manage'),
  singleFile('file', MEDIA_VIDEO_MAX_BYTES, [...MEDIA_IMAGE_MIME_TYPES, ...MEDIA_VIDEO_MIME_TYPES, ...MEDIA_AUDIO_MIME_TYPES], { diskDir: MEDIA_UPLOAD_DIR }),
  mediaController.upload,
);
mediaRouter.get('/assets/:id', requirePermission('media.read'), mediaController.getAsset);
mediaRouter.patch('/assets/:id', requirePermission('media.manage'), mediaController.renameAsset);
mediaRouter.delete('/assets/:id', requirePermission('media.manage'), mediaController.deleteAsset);

mediaRouter.get('/playlists', requirePermission('media.read'), mediaController.listPlaylists);
mediaRouter.post('/playlists', requirePermission('media.manage'), mediaController.createPlaylist);
mediaRouter.get('/playlists/:id', requirePermission('media.read'), mediaController.getPlaylist);
mediaRouter.put('/playlists/:id', requirePermission('media.manage'), mediaController.updatePlaylist);
mediaRouter.delete('/playlists/:id', requirePermission('media.manage'), mediaController.deletePlaylist);

mediaRouter.get('/schedules', requirePermission('media.read'), mediaController.listSchedules);
mediaRouter.post('/schedules', requirePermission('media.manage'), mediaController.createSchedule);
mediaRouter.get('/schedules/:id', requirePermission('media.read'), mediaController.getSchedule);
mediaRouter.put('/schedules/:id', requirePermission('media.manage'), mediaController.updateSchedule);
mediaRouter.delete('/schedules/:id', requirePermission('media.manage'), mediaController.deleteSchedule);
