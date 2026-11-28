import { Router } from 'express';
import { deviceController } from '../controllers/device.controller.js';
import { alertController, dashboardController } from '../controllers/dashboard.controller.js';
import { hotelController } from '../controllers/hotel.controller.js';
import { requirePermission } from '../middleware/auth.js';

export const hotelRouter = Router();
hotelRouter.get('/', requirePermission('hotels.read'), hotelController.list);
hotelRouter.post('/', requirePermission('hotels.create'), hotelController.create);
hotelRouter.get('/:hotelId', requirePermission('hotels.read'), hotelController.get);
hotelRouter.patch('/:hotelId', requirePermission('hotels.update'), hotelController.update);
hotelRouter.delete('/:hotelId', requirePermission('hotels.delete'), hotelController.remove);
hotelRouter.get('/:hotelId/rooms', requirePermission('rooms.read'), hotelController.listRooms);
hotelRouter.post('/:hotelId/rooms', requirePermission('rooms.create'), hotelController.createRoom);
hotelRouter.get('/:hotelId/rooms/:roomId', requirePermission('rooms.read'), hotelController.getRoom);
hotelRouter.patch('/:hotelId/rooms/:roomId', requirePermission('rooms.update'), hotelController.updateRoom);
hotelRouter.delete('/:hotelId/rooms/:roomId', requirePermission('rooms.delete'), hotelController.removeRoom);
hotelRouter.get('/:hotelId/enrollment-codes', requirePermission('devices.update'), hotelController.listEnrollment);
hotelRouter.post('/:hotelId/enrollment-codes', requirePermission('devices.update'), hotelController.createEnrollment);
hotelRouter.delete('/:hotelId/enrollment-codes/:tokenId', requirePermission('devices.update'), hotelController.revokeEnrollment);

export const deviceRouter = Router();
deviceRouter.get('/', requirePermission('devices.read'), deviceController.list);
deviceRouter.get('/:id', requirePermission('devices.read'), deviceController.get);
deviceRouter.patch('/:id', requirePermission('devices.update'), deviceController.update);
deviceRouter.delete('/:id', requirePermission('devices.delete'), deviceController.remove);

export const dashboardRouter = Router();
dashboardRouter.get('/summary', requirePermission('dashboard.read'), dashboardController.summary);
dashboardRouter.get('/trends', requirePermission('dashboard.read'), dashboardController.trends);
dashboardRouter.get('/breakdowns', requirePermission('dashboard.read'), dashboardController.breakdowns);
dashboardRouter.get('/system', requirePermission('dashboard.read', 'monitoring.read'), dashboardController.system);

export const alertRouter = Router();
alertRouter.get('/', requirePermission('monitoring.read'), alertController.list);
alertRouter.post('/:id/acknowledge', requirePermission('monitoring.manage'), alertController.acknowledge);
alertRouter.post('/:id/resolve', requirePermission('monitoring.manage'), alertController.resolve);
