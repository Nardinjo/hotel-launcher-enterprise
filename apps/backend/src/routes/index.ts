import { Router } from 'express';
import { authenticate, requirePasswordCurrent } from '../middleware/auth.js';
import { auditRouter } from './audit.routes.js';
import { authRouter } from './auth.routes.js';
import { healthRouter } from './health.routes.js';
import { permissionRouter, roleRouter } from './role.routes.js';
import { userRouter } from './user.routes.js';
import { alertRouter, dashboardRouter, deviceRouter, hotelRouter } from './fleet.routes.js';
import { deviceController } from '../controllers/device.controller.js';
import { deviceRegistrationLimiter } from '../middleware/rate-limit.js';

export const apiRouter = Router();

apiRouter.use('/health', healthRouter);
apiRouter.use('/auth', authRouter);
// TVs enrol themselves with a code; they have no user session.
apiRouter.post('/devices/register', deviceRegistrationLimiter, deviceController.register);

const protectedRouter = Router();
protectedRouter.use(authenticate, requirePasswordCurrent);
protectedRouter.use('/users', userRouter);
protectedRouter.use('/roles', roleRouter);
protectedRouter.use('/permissions', permissionRouter);
protectedRouter.use('/audit-logs', auditRouter);
protectedRouter.use('/hotels', hotelRouter);
protectedRouter.use('/devices', deviceRouter);
protectedRouter.use('/dashboard', dashboardRouter);
protectedRouter.use('/alerts', alertRouter);

apiRouter.use(protectedRouter);
