import { Router } from 'express';
import { roleController } from '../controllers/role.controller.js';
import { requirePermission } from '../middleware/auth.js';

export const roleRouter = Router();
export const permissionRouter = Router();

roleRouter.get('/', requirePermission('roles.read'), roleController.list);
roleRouter.post('/', requirePermission('roles.create'), roleController.create);
roleRouter.get('/:id', requirePermission('roles.read'), roleController.get);
roleRouter.patch('/:id', requirePermission('roles.update'), roleController.update);
roleRouter.delete('/:id', requirePermission('roles.delete'), roleController.remove);

permissionRouter.get('/', requirePermission('roles.read'), roleController.permissions);
