import type { Request, Response } from 'express';
import { systemService } from '../services/system.service.js';

export const systemController = {
  async info(_req: Request, res: Response) {
    res.json(await systemService.info());
  },
};
