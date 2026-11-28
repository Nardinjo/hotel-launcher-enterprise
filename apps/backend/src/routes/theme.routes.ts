import { Router } from 'express';
import { WALLPAPER_MAX_BYTES } from '@hle/shared';
import { themeController } from '../controllers/theme.controller.js';
import { requirePermission } from '../middleware/auth.js';
import { singleFile } from '../middleware/upload.js';
import { IMAGE_MIME_TYPES } from '../services/media.service.js';

export const themeRouter = Router();
themeRouter.get('/', requirePermission('branding.read'), themeController.list);
themeRouter.post('/', requirePermission('branding.manage'), themeController.create);
themeRouter.get('/:id', requirePermission('branding.read'), themeController.get);
themeRouter.patch('/:id', requirePermission('branding.manage'), themeController.update);
themeRouter.delete('/:id', requirePermission('branding.manage'), themeController.remove);
themeRouter.post('/:id/wallpapers', requirePermission('branding.manage'), singleFile('wallpaper', WALLPAPER_MAX_BYTES, IMAGE_MIME_TYPES), themeController.uploadWallpaper);
themeRouter.post('/:id/discard', requirePermission('branding.manage'), themeController.discard);
themeRouter.post('/:id/publish', requirePermission('branding.publish'), themeController.publish);
themeRouter.get('/:id/versions', requirePermission('branding.read'), themeController.versions);
themeRouter.post('/:id/versions/:version/restore', requirePermission('branding.publish'), themeController.restore);
themeRouter.put('/:id/hotels', requirePermission('branding.publish'), themeController.setHotels);
