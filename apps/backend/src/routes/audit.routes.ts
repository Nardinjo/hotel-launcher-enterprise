import { Router } from 'express';
import { auditController } from '../controllers/audit.controller.js';
import { requirePermission } from '../middleware/auth.js';

export const auditRouter = Router();

auditRouter.get('/', requirePermission('audit.read'), auditController.list);
auditRouter.get('/actions', requirePermission('audit.read'), auditController.actions);
auditRouter.get('/export', requirePermission('audit.read', 'audit.export'), auditController.export);
