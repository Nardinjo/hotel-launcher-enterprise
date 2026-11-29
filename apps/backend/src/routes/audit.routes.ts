import { Router } from 'express';
import { auditController } from '../controllers/audit.controller.js';
import { securityController } from '../controllers/security.controller.js';
import { requirePermission } from '../middleware/auth.js';

export const auditRouter = Router();

auditRouter.get('/', requirePermission('audit.read'), auditController.list);
auditRouter.get('/integrity', requirePermission('audit.read'), securityController.auditIntegrity);
auditRouter.get('/actions', requirePermission('audit.read'), auditController.actions);
auditRouter.get('/export', requirePermission('audit.read', 'audit.export'), auditController.export);
