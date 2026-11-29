import { Router } from 'express';
import { authenticateUserOrApiKey, requireAccountReady, requirePermission } from '../middleware/auth.js';
import { securityController } from '../controllers/security.controller.js';
import { auditRouter } from './audit.routes.js';
import { authRouter } from './auth.routes.js';
import { healthRouter } from './health.routes.js';
import { permissionRouter, roleRouter } from './role.routes.js';
import { lineupRouter } from './iptv.routes.js';
import { appRouter } from './app.routes.js';
import { otaRouter } from './ota.routes.js';
import { monitoringRouter } from './monitoring.routes.js';
import { assistRouter } from './assist.routes.js';
import { mediaRouter } from './media.routes.js';
import { messageRouter } from './message.routes.js';
import { analyticsRouter } from './analytics.routes.js';
import { settingsRouter, systemRouter } from './settings.routes.js';
import { apiKeyRouter } from './api-key.routes.js';
import { backupRouter } from './backup.routes.js';
import { settingsController } from '../controllers/settings.controller.js';
import { analyticsController } from '../controllers/analytics.controller.js';
import { messageController } from '../controllers/message.controller.js';
import { otaController } from '../controllers/ota.controller.js';
import { appController } from '../controllers/app.controller.js';
import { iptvController } from '../controllers/iptv.controller.js';
import { themeRouter } from './theme.routes.js';
import { userRouter } from './user.routes.js';
import { alertRouter, commandRouter, dashboardRouter, deviceRouter, hotelRouter } from './fleet.routes.js';
import { deviceController } from '../controllers/device.controller.js';
import { authenticateDevice } from '../middleware/device-auth.js';
import { deviceRegistrationLimiter } from '../middleware/rate-limit.js';

export const apiRouter = Router();

apiRouter.use('/health', healthRouter);
apiRouter.use('/auth', authRouter);
// The platform name and password rules, for the sign-in page.
apiRouter.get('/settings/public', settingsController.publicSettings);
// TVs enrol themselves with a code; they have no user session.
apiRouter.post('/devices/register', deviceRegistrationLimiter, deviceController.register);
// Endpoints for enrolled TVs, authenticated with their device credentials.
apiRouter.get('/device/config', authenticateDevice, deviceController.config);
apiRouter.get('/device/channels', authenticateDevice, iptvController.deviceChannels);
apiRouter.get('/device/epg', authenticateDevice, iptvController.deviceGuide);
apiRouter.get('/device/apps/releases/:releaseId/apk', authenticateDevice, appController.deviceDownload);
apiRouter.post('/device/apps/report', authenticateDevice, appController.deviceReport);
apiRouter.get('/device/ota/builds/:buildId/apk', authenticateDevice, otaController.deviceDownload);
apiRouter.post('/device/ota/report', authenticateDevice, otaController.deviceReport);
apiRouter.post('/device/messages/:id/read', authenticateDevice, messageController.deviceRead);
apiRouter.post('/device/usage', authenticateDevice, analyticsController.deviceUpload);

const protectedRouter = Router();
protectedRouter.use(authenticateUserOrApiKey, requireAccountReady);
protectedRouter.get('/security', requirePermission('settings.read'), securityController.overview);
protectedRouter.use('/users', userRouter);
protectedRouter.use('/roles', roleRouter);
protectedRouter.use('/permissions', permissionRouter);
protectedRouter.use('/audit-logs', auditRouter);
protectedRouter.use('/hotels', hotelRouter);
protectedRouter.use('/devices', deviceRouter);
protectedRouter.use('/dashboard', dashboardRouter);
protectedRouter.use('/alerts', alertRouter);
protectedRouter.use('/commands', commandRouter);
protectedRouter.use('/themes', themeRouter);
protectedRouter.use('/iptv/lineups', lineupRouter);
protectedRouter.use('/apps', appRouter);
protectedRouter.use('/ota', otaRouter);
protectedRouter.use('/monitoring', monitoringRouter);
protectedRouter.use('/assist', assistRouter);
protectedRouter.use('/media', mediaRouter);
protectedRouter.use('/messages', messageRouter);
protectedRouter.use('/analytics', analyticsRouter);
protectedRouter.use('/settings', settingsRouter);
protectedRouter.use('/system', systemRouter);
protectedRouter.use('/api-keys', apiKeyRouter);
protectedRouter.use('/backups', backupRouter);

apiRouter.use(protectedRouter);
