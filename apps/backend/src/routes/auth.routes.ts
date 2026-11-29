import { Router } from 'express';
import { authController } from '../controllers/auth.controller.js';
import { authenticate } from '../middleware/auth.js';
import { requireCsrf } from '../middleware/csrf.js';
import { loginLimiter, refreshLimiter, sensitiveLimiter } from '../middleware/rate-limit.js';

export const authRouter = Router();

authRouter.post('/login', loginLimiter, authController.login);
authRouter.post('/login/two-factor', loginLimiter, authController.loginTwoFactor);
authRouter.post('/refresh', refreshLimiter, requireCsrf, authController.refresh);
authRouter.post('/logout', requireCsrf, authController.logout);
// The endpoints below stay reachable for users who must change their password.
authRouter.get('/me', authenticate, authController.me);
authRouter.post('/change-password', authenticate, sensitiveLimiter, authController.changePassword);
authRouter.post('/logout-all', authenticate, authController.logoutAll);
authRouter.get('/sessions', authenticate, authController.sessions);
authRouter.delete('/sessions/:id', authenticate, authController.revokeSession);
authRouter.get('/two-factor', authenticate, authController.twoFactorStatus);
authRouter.post('/two-factor/setup', authenticate, sensitiveLimiter, authController.twoFactorSetup);
authRouter.post('/two-factor/enable', authenticate, sensitiveLimiter, authController.twoFactorEnable);
authRouter.post('/two-factor/disable', authenticate, sensitiveLimiter, authController.twoFactorDisable);
authRouter.post('/two-factor/recovery-codes', authenticate, sensitiveLimiter, authController.recoveryCodes);
