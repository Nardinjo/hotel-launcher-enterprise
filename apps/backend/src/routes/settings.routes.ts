import { Router } from 'express';
import { settingsController } from '../controllers/settings.controller.js';
import { systemController } from '../controllers/system.controller.js';
import { requirePermission } from '../middleware/auth.js';

export const settingsRouter = Router();
settingsRouter.get('/', requirePermission('settings.read'), settingsController.get);
settingsRouter.put('/', requirePermission('settings.manage'), settingsController.update);

export const systemRouter = Router();
systemRouter.get('/', requirePermission('settings.read'), systemController.info);
