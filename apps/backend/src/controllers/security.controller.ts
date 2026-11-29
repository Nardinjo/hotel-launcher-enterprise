import type { Request, Response } from 'express';
import { auditChainService } from '../services/audit-chain.service.js';
import { securityService } from '../services/security.service.js';

export const securityController = {
  async overview(_req: Request, res: Response) {
    res.json(await securityService.overview());
  },
  /** Seals what is waiting, then checks the whole chain. */
  async auditIntegrity(_req: Request, res: Response) {
    await auditChainService.sealPending();
    res.json(await auditChainService.verify());
  },
};
