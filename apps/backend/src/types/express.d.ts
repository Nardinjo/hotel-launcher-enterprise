import type { DeviceRow } from '../models/fleet.model.js';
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
      /** The TV's row as authentication loaded it, so handlers need not load it again. */
      device?: DeviceRow;
    }
  }
}

export {};
