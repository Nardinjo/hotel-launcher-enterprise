import { Router } from 'express';
import { authenticateUserOrApiKey, requireAccountReady, requirePermission } from '../middleware/auth.js';
import { securityController } from '../controllers/security.controller.js';
import { auditRouter } from './audit.routes.js';
import { authRouter } from './auth.routes.js';
import { healthRouter } from './health.routes.js';
import { metricsEndpoint } from '../monitoring/metrics.js';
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
import { alertRouter, commandRouter, dashboardRouter, deviceRouter, hotelRouter, pendingDeviceRouter } from './fleet.routes.js';
import { deviceController } from '../controllers/device.controller.js';
import { wakeUpController } from '../controllers/wake-up.controller.js';
import { welcomeController } from '../controllers/welcome.controller.js';
import { welcomeRouter } from './welcome.routes.js';
import { authenticateDevice } from '../middleware/device-auth.js';
import { deviceLimiter, deviceRegistrationLimiter, pairingStatusLimiter, publicLimiter, userLimiter } from '../middleware/rate-limit.js';
import { pairingController } from '../controllers/pairing.controller.js';
import { lanController } from '../controllers/lan.controller.js';

export const apiRouter = Router();

apiRouter.use('/health', healthRouter);
// For Prometheus, with its own token (METRICS_TOKEN).
apiRouter.get('/metrics', metricsEndpoint);
apiRouter.use('/auth', publicLimiter, authRouter);
// The platform name and password rules, for the sign-in page.
apiRouter.get('/settings/public', publicLimiter, settingsController.publicSettings);
// TVs enrol themselves with a code; they have no user session.
apiRouter.post('/devices/register', deviceRegistrationLimiter, deviceController.register);
// New TVs announce themselves without a code and wait until staff add them in the web admin.
// Registered before the TV router so they skip device authentication.
apiRouter.post('/device/pairing', deviceRegistrationLimiter, pairingController.announce);
apiRouter.get('/device/pairing', pairingStatusLimiter, pairingController.status);

// Endpoints for enrolled TVs, authenticated with their device credentials and limited per TV.
const tvRouter = Router();
tvRouter.use(authenticateDevice, deviceLimiter);
tvRouter.get('/config', deviceController.config);
tvRouter.get('/channels', iptvController.deviceChannels);
tvRouter.get('/epg', iptvController.deviceGuide);
tvRouter.get('/apps/releases/:releaseId/apk', appController.deviceDownload);
tvRouter.post('/apps/report', appController.deviceReport);
tvRouter.get('/ota/builds/:buildId/apk', otaController.deviceDownload);
tvRouter.post('/ota/report', otaController.deviceReport);
tvRouter.post('/messages/:id/read', messageController.deviceRead);
tvRouter.post('/usage', analyticsController.deviceUpload);
tvRouter.get('/weather', welcomeController.deviceWeather);
tvRouter.post('/reception-call', welcomeController.deviceReceptionCall);
tvRouter.put('/alarm', wakeUpController.deviceSet);
tvRouter.delete('/alarm', wakeUpController.deviceClear);
tvRouter.post('/alarm/rang', wakeUpController.deviceRang);
tvRouter.post('/lan/report', lanController.deviceReport);
apiRouter.use('/device', tvRouter);

const protectedRouter = Router();
protectedRouter.use(authenticateUserOrApiKey, userLimiter, requireAccountReady);
protectedRouter.get('/security', requirePermission('settings.read'), securityController.overview);
protectedRouter.use('/users', userRouter);
protectedRouter.use('/roles', roleRouter);
protectedRouter.use('/permissions', permissionRouter);
protectedRouter.use('/audit-logs', auditRouter);
protectedRouter.use('/hotels', hotelRouter);
protectedRouter.use('/devices', deviceRouter);
protectedRouter.use('/pending-devices', pendingDeviceRouter);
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
protectedRouter.use('/welcome', welcomeRouter);
protectedRouter.use('/messages', messageRouter);
protectedRouter.use('/analytics', analyticsRouter);
protectedRouter.use('/settings', settingsRouter);
protectedRouter.use('/system', systemRouter);
protectedRouter.use('/api-keys', apiKeyRouter);
protectedRouter.use('/backups', backupRouter);

apiRouter.use(protectedRouter);
