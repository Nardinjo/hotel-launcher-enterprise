import { Router } from 'express';
import { analyticsController } from '../controllers/analytics.controller.js';
import { requirePermission } from '../middleware/auth.js';

export const analyticsRouter = Router();
analyticsRouter.get('/', requirePermission('analytics.read'), analyticsController.report);
analyticsRouter.get('/export', requirePermission('analytics.export'), analyticsController.export);
