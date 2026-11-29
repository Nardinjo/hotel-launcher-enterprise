import type { Principal } from '../services/principal.service.js';
import type { RequestContext } from '../services/request-context.js';

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      ctx: RequestContext;
      auth?: Principal;
      /** Set by authenticateDevice for requests made by a TV. */
      deviceId?: string;
    }
  }
}

export {};
