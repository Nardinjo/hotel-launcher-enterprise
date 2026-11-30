import { Router } from 'express';
import { assistController } from '../controllers/assist.controller.js';
import { requirePermission } from '../middleware/auth.js';

export const assistRouter = Router();
const assist = requirePermission('remote.assist');

assistRouter.get('/sessions', assist, assistController.list);
assistRouter.post('/sessions', assist, assistController.start);
assistRouter.post('/screenshot', assist, assistController.screenshot);
assistRouter.get('/sessions/:id', assist, assistController.get);
assistRouter.post('/sessions/:id/end', assist, assistController.end);
assistRouter.post('/sessions/:id/logs', assist, assistController.collectLogs);
assistRouter.get('/sessions/:id/logs', assist, assistController.logs);
