import { Router } from 'express';
import { userController } from '../controllers/user.controller.js';
import { requirePermission } from '../middleware/auth.js';

export const userRouter = Router();

userRouter.get('/', requirePermission('users.read'), userController.list);
userRouter.post('/', requirePermission('users.create'), userController.create);
userRouter.get('/:id', requirePermission('users.read'), userController.get);
userRouter.patch('/:id', requirePermission('users.update'), userController.update);
userRouter.delete('/:id', requirePermission('users.delete'), userController.remove);
userRouter.post('/:id/reset-password', requirePermission('users.update'), userController.resetPassword);
userRouter.post('/:id/two-factor/reset', requirePermission('users.update'), userController.resetTwoFactor);
userRouter.post('/:id/unlock', requirePermission('users.update'), userController.unlock);
userRouter.post('/:id/revoke-sessions', requirePermission('users.update'), userController.revokeSessions);
