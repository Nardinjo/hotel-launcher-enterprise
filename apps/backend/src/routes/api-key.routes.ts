import { Router } from 'express';
import { apiKeyController } from '../controllers/api-key.controller.js';
import { requirePermission } from '../middleware/auth.js';

export const apiKeyRouter = Router();
apiKeyRouter.get('/', requirePermission('apikeys.manage'), apiKeyController.list);
apiKeyRouter.post('/', requirePermission('apikeys.manage'), apiKeyController.create);
apiKeyRouter.post('/:id/revoke', requirePermission('apikeys.manage'), apiKeyController.revoke);
