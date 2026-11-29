import type { Request, Response } from 'express';
import { z } from 'zod';
import { JOB_STATUSES } from '@hle/shared';
import { jobQueue } from '../services/job-queue.service.js';
import { systemService } from '../services/system.service.js';
import { parse } from '../utils/validation.js';
import { actorOf } from './user.controller.js';
import { pageQuerySchema } from '../utils/pagination.js';

const listJobs = pageQuerySchema.extend({ status: z.enum(JOB_STATUSES).optional(), type: z.string().trim().max(64).optional() });
const jobId = z.object({ id: z.uuid() });

export const systemController = {
  async info(_req: Request, res: Response) {
    res.json(await systemService.info());
  },
  async jobs(req: Request, res: Response) {
    res.json(await jobQueue.list(parse(listJobs, req.query)));
  },
  async jobTypes(_req: Request, res: Response) {
    res.json(await jobQueue.types());
  },
  async retryJob(req: Request, res: Response) {
    res.json(await jobQueue.retry(actorOf(req).ctx, parse(jobId, req.params).id));
  },
};
