import { Router } from 'express';
import { authenticate, requirePasswordCurrent } from '../middleware/auth.js';
import { auditRouter } from './audit.routes.js';
import { authRouter } from './auth.routes.js';
import { healthRouter } from './health.routes.js';
import { permissionRouter, roleRouter } from './role.routes.js';
import { userRouter } from './user.routes.js';

export const apiRouter = Router();

apiRouter.use('/health', healthRouter);
apiRouter.use('/auth', authRouter);

const protectedRouter = Router();
protectedRouter.use(authenticate, requirePasswordCurrent);
protectedRouter.use('/users', userRouter);
protectedRouter.use('/roles', roleRouter);
protectedRouter.use('/permissions', permissionRouter);
protectedRouter.use('/audit-logs', auditRouter);

apiRouter.use(protectedRouter);
