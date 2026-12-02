import { Router } from 'express';
import { commandController } from '../controllers/command.controller.js';
import { appController } from '../controllers/app.controller.js';
import { deviceController } from '../controllers/device.controller.js';
import { alertController, dashboardController } from '../controllers/dashboard.controller.js';
import { hotelController } from '../controllers/hotel.controller.js';
import { wakeUpController } from '../controllers/wake-up.controller.js';
import { welcomeController } from '../controllers/welcome.controller.js';
import { pairingController } from '../controllers/pairing.controller.js';
import { lanController } from '../controllers/lan.controller.js';
import { requirePermission } from '../middleware/auth.js';
import { singleFile } from '../middleware/upload.js';
import { IMAGE_MIME_TYPES, LOGO_MAX_BYTES } from '../services/media.service.js';

export const hotelRouter = Router();
hotelRouter.get('/', requirePermission('hotels.read'), hotelController.list);
hotelRouter.post('/', requirePermission('hotels.create'), hotelController.create);
hotelRouter.get('/:hotelId', requirePermission('hotels.read'), hotelController.get);
hotelRouter.patch('/:hotelId', requirePermission('hotels.update'), hotelController.update);
hotelRouter.delete('/:hotelId', requirePermission('hotels.delete'), hotelController.remove);
hotelRouter.post('/:hotelId/logo', requirePermission('hotels.update'), singleFile('logo', LOGO_MAX_BYTES, IMAGE_MIME_TYPES), hotelController.uploadLogo);
hotelRouter.delete('/:hotelId/logo', requirePermission('hotels.update'), hotelController.removeLogo);
hotelRouter.get('/:hotelId/rooms', requirePermission('rooms.read'), hotelController.listRooms);
hotelRouter.get('/:hotelId/rooms/export', requirePermission('rooms.read'), hotelController.exportRooms);
hotelRouter.post('/:hotelId/rooms/import', requirePermission('rooms.create', 'rooms.update'), singleFile('file', 2 * 1024 * 1024), hotelController.importRooms);
hotelRouter.post('/:hotelId/rooms', requirePermission('rooms.create'), hotelController.createRoom);
hotelRouter.post('/:hotelId/rooms/bulk-status', requirePermission('rooms.update'), hotelController.bulkRoomStatus);
hotelRouter.get('/:hotelId/rooms/:roomId', requirePermission('rooms.read'), hotelController.getRoom);
hotelRouter.patch('/:hotelId/rooms/:roomId', requirePermission('rooms.update'), hotelController.updateRoom);
hotelRouter.post('/:hotelId/rooms/:roomId/check-in', requirePermission('rooms.update'), hotelController.checkIn);
hotelRouter.post('/:hotelId/rooms/:roomId/check-out', requirePermission('rooms.update'), hotelController.checkOut);
hotelRouter.get('/:hotelId/rooms/:roomId/stays', requirePermission('rooms.read'), hotelController.roomStays);
hotelRouter.get('/:hotelId/wake-up-alarms', requirePermission('rooms.read'), wakeUpController.list);
hotelRouter.put('/:hotelId/rooms/:roomId/wake-up-alarm', requirePermission('rooms.update'), wakeUpController.set);
hotelRouter.delete('/:hotelId/rooms/:roomId/wake-up-alarm', requirePermission('rooms.update'), wakeUpController.clear);
hotelRouter.delete('/:hotelId/rooms/:roomId', requirePermission('rooms.delete'), hotelController.removeRoom);
hotelRouter.get('/:hotelId/apps', requirePermission('apps.read'), appController.hotelApps);
hotelRouter.put('/:hotelId/apps/order', requirePermission('apps.manage'), appController.setOrder);
hotelRouter.get('/:hotelId/welcome', requirePermission('hotels.read'), welcomeController.get);
hotelRouter.put('/:hotelId/welcome', requirePermission('hotels.update'), welcomeController.update);
hotelRouter.post('/:hotelId/welcome/web-page', requirePermission('hotels.update'), welcomeController.renewWebPage);
hotelRouter.delete('/:hotelId/welcome/web-page', requirePermission('hotels.update'), welcomeController.removeWebPage);
hotelRouter.get('/:hotelId/enrollment-codes', requirePermission('devices.update'), hotelController.listEnrollment);
hotelRouter.post('/:hotelId/enrollment-codes', requirePermission('devices.update'), hotelController.createEnrollment);
hotelRouter.delete('/:hotelId/enrollment-codes/:tokenId', requirePermission('devices.update'), hotelController.revokeEnrollment);

export const deviceRouter = Router();
deviceRouter.get('/', requirePermission('devices.read'), deviceController.list);
deviceRouter.get('/facets', requirePermission('devices.read'), deviceController.facets);
deviceRouter.get('/export', requirePermission('devices.read'), deviceController.exportCsv);
deviceRouter.post('/bulk-tags', requirePermission('devices.update'), deviceController.bulkTags);
deviceRouter.get('/:id', requirePermission('devices.read'), deviceController.get);
deviceRouter.patch('/:id', requirePermission('devices.update'), deviceController.update);
deviceRouter.get('/:id/commands', requirePermission('devices.read'), commandController.forDevice);
deviceRouter.get('/:id/history', requirePermission('devices.read'), deviceController.history);
/** Other TVs on this TV's network, and installs it runs on them. */
deviceRouter.get('/:id/lan', requirePermission('devices.read'), lanController.status);
deviceRouter.put('/:id/tags', requirePermission('devices.update'), deviceController.setTags);
deviceRouter.post('/:id/replace', requirePermission('devices.update', 'devices.delete'), deviceController.replace);
deviceRouter.delete('/:id', requirePermission('devices.delete'), deviceController.remove);

/** TVs that announced themselves and wait to be added to a hotel. */
export const pendingDeviceRouter = Router();
pendingDeviceRouter.get('/', requirePermission('devices.update'), pairingController.list);
pendingDeviceRouter.post('/:id/claim', requirePermission('devices.update'), pairingController.claim);
pendingDeviceRouter.delete('/:id', requirePermission('devices.update'), pairingController.dismiss);

export const dashboardRouter = Router();
dashboardRouter.get('/summary', requirePermission('dashboard.read'), dashboardController.summary);
dashboardRouter.get('/trends', requirePermission('dashboard.read'), dashboardController.trends);
dashboardRouter.get('/breakdowns', requirePermission('dashboard.read'), dashboardController.breakdowns);
dashboardRouter.get('/system', requirePermission('dashboard.read', 'monitoring.read'), dashboardController.system);

export const alertRouter = Router();
alertRouter.get('/', requirePermission('monitoring.read'), alertController.list);
alertRouter.post('/:id/acknowledge', requirePermission('monitoring.manage'), alertController.acknowledge);
alertRouter.post('/:id/resolve', requirePermission('monitoring.manage'), alertController.resolve);

export const commandRouter = Router();
commandRouter.get('/', requirePermission('devices.read'), commandController.list);
commandRouter.post('/', requirePermission('devices.command'), commandController.create);
commandRouter.get('/:id', requirePermission('devices.read'), commandController.get);
commandRouter.get('/:id/devices', requirePermission('devices.read'), commandController.devices);
commandRouter.post('/:id/cancel', requirePermission('devices.command'), commandController.cancel);
