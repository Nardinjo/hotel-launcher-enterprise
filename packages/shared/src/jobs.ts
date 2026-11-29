/** Work the server does in the background: notifications, clean-ups, scheduled backups. */
export const JOB_STATUSES = ['queued', 'running', 'succeeded', 'failed'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/** What each kind of background job does, in words for the System page. */
export const JOB_TYPE_LABELS: Record<string, string> = {
  'notification.deliver': 'Send an alert notification',
  'backup.scheduled': 'Daily backup',
  'cleanup.refresh_tokens': 'Remove expired sign-ins',
  'cleanup.device_history': 'Remove old TV history',
  'cleanup.programmes': 'Remove past programme guide entries',
  'cleanup.audit_log': 'Remove audit entries past retention',
  'cleanup.usage': 'Remove viewing data past retention',
  'cleanup.notifications': 'Remove old notification records',
  'cleanup.jobs': 'Remove finished background jobs',
  'cleanup.image_variants': 'Remove smaller copies of deleted images',
};

export interface BackgroundJob {
  id: string;
  type: string;
  label: string;
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  runAt: string;
  lastError: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface JobQueueSummary {
  queued: number;
  running: number;
  /** Jobs that gave up after their last attempt and were not retried. */
  failed: number;
  succeededLastDay: number;
  /** Oldest job waiting past its time, in seconds: the queue is behind when this grows. */
  oldestWaitingSeconds: number | null;
}

export interface JobListParams {
  status?: JobStatus;
  type?: string;
  page?: number;
  pageSize?: number;
}

/** Finished jobs are kept this long for the System page, then removed. */
export const JOB_RETENTION_DAYS = 7;
