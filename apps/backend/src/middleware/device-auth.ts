import type { RequestHandler } from 'express';
import { deviceService } from '../services/device.service.js';
import { AppError } from '../utils/errors.js';

/**
 * Authenticates a TV with the credentials issued at enrollment, sent as
 * `Authorization: Device <deviceId>:<secret>`.
 */
export const authenticateDevice: RequestHandler = async (req, _res, next) => {
  const header = req.headers.authorization ?? '';
  const match = /^Device ([^:\s]+):(\S+)$/.exec(header);
  const device = match ? await deviceService.authenticate(match[1]!, match[2]!) : null;
  if (!device) return next(new AppError(401, 'DEVICE_UNAUTHORIZED', 'Device authentication failed'));
  req.deviceId = device.id;
  req.device = device;
  next();
};
