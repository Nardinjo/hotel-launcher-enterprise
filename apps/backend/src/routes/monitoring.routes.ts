import { Router } from 'express';
import { monitoringController } from '../controllers/monitoring.controller.js';
import { requirePermission } from '../middleware/auth.js';

export const monitoringRouter = Router();
const read = requirePermission('monitoring.read');
const manage = requirePermission('monitoring.manage');

monitoringRouter.get('/overview', read, monitoringController.overview);
monitoringRouter.get('/rules', read, monitoringController.rules);
monitoringRouter.put('/rules/defaults', manage, monitoringController.setDefaults);
monitoringRouter.put('/rules/hotels/:hotelId', manage, monitoringController.setHotelRules);
monitoringRouter.get('/maintenance', read, monitoringController.maintenance);
monitoringRouter.post('/maintenance', manage, monitoringController.createMaintenance);
monitoringRouter.delete('/maintenance/:id', manage, monitoringController.endMaintenance);
monitoringRouter.get('/notifications/settings', read, monitoringController.notificationSettings);
monitoringRouter.get('/notifications/channels', read, monitoringController.channels);
monitoringRouter.post('/notifications/channels', manage, monitoringController.createChannel);
monitoringRouter.put('/notifications/channels/:id', manage, monitoringController.updateChannel);
monitoringRouter.delete('/notifications/channels/:id', manage, monitoringController.deleteChannel);
monitoringRouter.post('/notifications/channels/:id/test', manage, monitoringController.testChannel);
monitoringRouter.post('/notifications/channels/:id/rotate-secret', manage, monitoringController.rotateSecret);
monitoringRouter.get('/notifications/deliveries', read, monitoringController.deliveries);
