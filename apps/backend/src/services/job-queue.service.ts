import { hostname } from 'node:os';
import { randomUUID } from 'node:crypto';
import { JOB_TYPE_LABELS, type BackgroundJob, type JobListParams, type JobQueueSummary, type Paginated } from '@hle/shared';
import { logger } from '../config/logger.js';
import { JobRepository, type JobRow } from '../repositories/job.repository.js';
import { Errors } from '../utils/errors.js';
import { nowIso, toIso, toIsoRequired } from '../utils/time.js';
import { auditService } from './audit.service.js';
import type { RequestContext } from './request-context.js';

export interface JobContext {
  /** 1 on the first try. */
  attempt: number;
  maxAttempts: number;
  /** True when no attempt comes after this one. */
  lastAttempt: boolean;
}

export interface JobDefinition<P> {
  run: (payload: P, ctx: JobContext) => Promise<void>;
  /** Tries before the job counts as failed. */
  maxAttempts: number;
  /** Wait before try `attempt + 1` after try `attempt` failed. */
  retryDelayMs: (attempt: number) => number;
}

export interface EnqueueOptions {
  /** Not before this time (default now). */
  runAt?: Date;
  /** Queued once: a second job with the same key is not added, from this or any other server. */
  uniqueKey?: string;
}

/** A job running longer than this is taken to have lost its server, and runs again. */
const STALE_AFTER_MS = 15 * 60_000;
const DAY_MS = 86_400_000;

const toJob = (r: JobRow): BackgroundJob => ({
  id: r.id,
  type: r.type,
  label: JOB_TYPE_LABELS[r.type] ?? r.type,
  status: r.status,
  attempts: Number(r.attempts),
  maxAttempts: Number(r.max_attempts),
  runAt: toIsoRequired(r.run_at),
  lastError: r.last_error,
  createdAt: toIsoRequired(r.created_at),
  finishedAt: toIso(r.finished_at),
});

/**
 * Durable queue for work that should not hold up a request or a heartbeat, or must survive a
 * restart: jobs are rows, claimed by whichever server instance is free, retried with a delay, and
 * kept as failed (for the System page) after their last try.
 */
export class JobQueue {
  private readonly definitions = new Map<string, JobDefinition<unknown>>();
  private readonly worker = `${hostname()}:${process.pid}`;
  private timer: NodeJS.Timeout | null = null;
  private running = 0;
  private stopped = true;
  private pumping = false;
  private concurrency = 4;

  constructor(private readonly repo = new JobRepository()) {}

  define<P>(type: string, definition: JobDefinition<P>): void {
    this.definitions.set(type, definition as JobDefinition<unknown>);
  }

  /** Queues a job. Returns false when a job with the same unique key exists already. */
  async enqueue<P>(type: string, payload: P, options: EnqueueOptions = {}): Promise<boolean> {
    const def = this.definitions.get(type);
    if (!def) throw new Error(`Unknown job type ${type}`);
    const now = nowIso();
    const added = await this.repo.insert({
      id: randomUUID(),
      type,
      payload: JSON.stringify(payload),
      status: 'queued',
      attempts: 0,
      max_attempts: def.maxAttempts,
      run_at: (options.runAt ?? new Date()).toISOString(),
      locked_at: null,
      locked_by: null,
      last_error: null,
      unique_key: options.uniqueKey ?? null,
      created_at: now,
      updated_at: now,
      finished_at: null,
    });
    if (added && !options.runAt) this.kick();
    return added;
  }

  /** Starts working the queue: polls every `pollMs`, and at once when a job is queued here. */
  start(options: { concurrency?: number; pollMs?: number } = {}): () => Promise<void> {
    this.concurrency = options.concurrency ?? 4;
    this.stopped = false;
    const pollMs = options.pollMs ?? 1000;
    void this.repo.requeueStale(new Date(Date.now() - STALE_AFTER_MS).toISOString(), nowIso()).catch((err: unknown) => logger.error({ err }, 'Requeueing stale jobs failed'));
    this.timer = setInterval(() => this.kick(), pollMs);
    this.timer.unref();
    this.kick();
    return async () => {
      this.stopped = true;
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      while (this.running > 0) await new Promise((r) => setTimeout(r, 20));
    };
  }

  private kick(): void {
    if (this.stopped || this.pumping) return;
    this.pumping = true;
    void this.pump()
      .catch((err: unknown) => logger.error({ err }, 'Background job queue failed'))
      .finally(() => {
        this.pumping = false;
      });
  }

  private async pump(): Promise<void> {
    while (!this.stopped && this.running < this.concurrency) {
      const jobs = await this.repo.claim(this.concurrency - this.running, this.worker, nowIso());
      if (!jobs.length) return;
      for (const job of jobs) {
        this.running++;
        void this.execute(job).finally(() => {
          this.running--;
          this.kick();
        });
      }
    }
  }

  /** Runs every due job until none is left; for tests and the command line. */
  async drain(): Promise<void> {
    for (;;) {
      const jobs = await this.repo.claim(this.concurrency, this.worker, nowIso());
      if (!jobs.length) return;
      await Promise.all(jobs.map((j) => this.execute(j)));
    }
  }

  private async execute(job: JobRow): Promise<void> {
    const def = this.definitions.get(job.type);
    const attempt = Number(job.attempts);
    const maxAttempts = Number(job.max_attempts);
    const started = Date.now();
    try {
      if (!def) throw new Error(`No handler for job type ${job.type}`);
      await def.run(JSON.parse(job.payload), { attempt, maxAttempts, lastAttempt: attempt >= maxAttempts });
      await this.repo.succeed(job.id, nowIso());
      logger.debug({ job: job.type, id: job.id, ms: Date.now() - started }, 'Background job done');
    } catch (err) {
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 1000);
      const retryAt = def && attempt < maxAttempts ? new Date(Date.now() + def.retryDelayMs(attempt)).toISOString() : null;
      await this.repo.fail(job.id, message, retryAt, nowIso()).catch((e: unknown) => logger.error({ err: e, id: job.id }, 'Recording a job failure failed'));
      logger[retryAt ? 'warn' : 'error']({ job: job.type, id: job.id, attempt, error: message }, retryAt ? 'Background job failed, will retry' : 'Background job failed');
    }
  }

  // ---- For the System page ----

  list(params: JobListParams): Promise<Paginated<BackgroundJob>> {
    return this.repo.list({ status: params.status, type: params.type }, { page: params.page ?? 1, pageSize: params.pageSize ?? 25 }, (rows) => rows.map(toJob));
  }

  async summary(): Promise<JobQueueSummary> {
    const now = new Date();
    const [counts, succeeded, oldest] = await Promise.all([this.repo.countByStatus(), this.repo.succeededSince(new Date(now.getTime() - DAY_MS).toISOString()), this.repo.oldestDue(now.toISOString())]);
    return {
      queued: counts.queued,
      running: counts.running,
      failed: counts.failed,
      succeededLastDay: succeeded,
      oldestWaitingSeconds: oldest ? Math.max(0, Math.round((now.getTime() - Date.parse(toIsoRequired(oldest))) / 1000)) : null,
    };
  }

  types(): Promise<string[]> {
    return this.repo.distinctTypes();
  }

  async retry(ctx: RequestContext, id: string): Promise<BackgroundJob> {
    const job = await this.repo.findById(id);
    if (!job) throw Errors.notFound('Background job');
    if (job.status !== 'failed') throw Errors.conflict('Only failed jobs can be run again');
    await this.repo.retry(id, nowIso());
    await auditService.record(ctx, { action: 'job.retry', entityType: 'background_job', entityId: id, metadata: { type: job.type, lastError: job.last_error } });
    this.kick();
    return toJob((await this.repo.findById(id))!);
  }

  purge(days: number): Promise<number> {
    return this.repo.purgeFinished(new Date(Date.now() - days * DAY_MS).toISOString());
  }
}

export const jobQueue = new JobQueue();
