import { Router } from 'express';
import { messageController } from '../controllers/message.controller.js';
import { requirePermission } from '../middleware/auth.js';

// Emergency broadcasts also need messages.emergency; the service checks it per message.
export const messageRouter = Router();
messageRouter.get('/templates', requirePermission('messages.read'), messageController.listTemplates);
messageRouter.post('/templates', requirePermission('messages.send'), messageController.createTemplate);
messageRouter.put('/templates/:id', requirePermission('messages.send'), messageController.updateTemplate);
messageRouter.delete('/templates/:id', requirePermission('messages.send'), messageController.deleteTemplate);

messageRouter.get('/', requirePermission('messages.read'), messageController.list);
messageRouter.post('/', requirePermission('messages.send'), messageController.create);
messageRouter.get('/:id', requirePermission('messages.read'), messageController.get);
messageRouter.get('/:id/recipients', requirePermission('messages.read'), messageController.recipients);
messageRouter.post('/:id/withdraw', requirePermission('messages.send'), messageController.withdraw);
