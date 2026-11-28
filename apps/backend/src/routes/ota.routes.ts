import { Router } from 'express';
import { APK_MAX_BYTES } from '@hle/shared';
import { otaController } from '../controllers/ota.controller.js';
import { requirePermission } from '../middleware/auth.js';
import { singleFile } from '../middleware/upload.js';
import { APK_UPLOAD_DIR } from '../services/app-storage.js';

export const otaRouter = Router();
otaRouter.get('/builds', requirePermission('ota.read'), otaController.listBuilds);
otaRouter.post('/builds/upload', requirePermission('ota.manage'), singleFile('apk', APK_MAX_BYTES, undefined, { diskDir: APK_UPLOAD_DIR }), otaController.uploadBuild);
otaRouter.patch('/builds/:id', requirePermission('ota.manage'), otaController.updateBuild);
otaRouter.delete('/builds/:id', requirePermission('ota.manage'), otaController.deleteBuild);
otaRouter.get('/campaigns', requirePermission('ota.read'), otaController.listCampaigns);
otaRouter.post('/campaigns', requirePermission('ota.manage'), otaController.createCampaign);
otaRouter.get('/campaigns/:id', requirePermission('ota.read'), otaController.getCampaign);
otaRouter.put('/campaigns/:id', requirePermission('ota.manage'), otaController.updateCampaign);
otaRouter.post('/campaigns/:id/actions', requirePermission('ota.manage'), otaController.act);
otaRouter.delete('/campaigns/:id', requirePermission('ota.manage'), otaController.deleteCampaign);
otaRouter.get('/campaigns/:id/devices', requirePermission('ota.read'), otaController.devices);
