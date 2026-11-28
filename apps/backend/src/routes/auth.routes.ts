import { Router } from 'express';
import { authController } from '../controllers/auth.controller.js';
import { authenticate } from '../middleware/auth.js';
import { requireCsrf } from '../middleware/csrf.js';
import { loginLimiter, refreshLimiter } from '../middleware/rate-limit.js';

export const authRouter = Router();

authRouter.post('/login', loginLimiter, authController.login);
authRouter.post('/refresh', refreshLimiter, requireCsrf, authController.refresh);
authRouter.post('/logout', requireCsrf, authController.logout);
// The endpoints below stay reachable for users who must change their password.
authRouter.get('/me', authenticate, authController.me);
authRouter.post('/change-password', authenticate, authController.changePassword);
authRouter.post('/logout-all', authenticate, authController.logoutAll);
authRouter.get('/sessions', authenticate, authController.sessions);
authRouter.delete('/sessions/:id', authenticate, authController.revokeSession);
