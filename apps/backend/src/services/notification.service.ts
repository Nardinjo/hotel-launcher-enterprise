import { jobQueue, type JobContext } from './job-queue.service.js';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import nodemailer, { type Transporter } from 'nodemailer';
import {
  ALERT_SEVERITIES,
  type Alert,
  type AlertSeverity,
  type NotificationChannel,
  type NotificationChannelInput,
  type NotificationChannelKind,
  type NotificationDelivery,
  type NotificationEvent,
  type NotificationSettings,
  type WebhookPayload,
} from '@hle/shared';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { db } from '../database/knex.js';
import { eventBus } from '../realtime/event-bus.js';
import { MonitoringRepository, type ChannelRow, type DeliveryRow } from '../repositories/monitoring.repository.js';
import { Errors } from '../utils/errors.js';
import { nowIso, parseJson, toIso, toIsoRequired } from '../utils/time.js';
import { auditService } from './audit.service.js';
import { canAccessHotel, type HotelScope } from './hotel-scope.js';
import type { Actor } from './user.service.js';

const WEBHOOK_TIMEOUT_MS = 10_000;
const DELIVERY_RETENTION_DAYS = 30;
const SEVERITY_LABEL: Record<AlertSeverity, string> = { info: 'Info', warning: 'Warning', critical: 'Critical' };

const invalid = (path: string, message: string) => Errors.validation([{ path, message }]);
const rank = (s: string) => ALERT_SEVERITIES.indexOf(s as AlertSeverity);

/** Whether a channel wants this alert event. Alerts without a hotel go to channels for every hotel. */
export function channelWants(channel: { enabled: boolean; minSeverity: AlertSeverity; hotelIds: string[]; notifyResolved: boolean }, alert: Alert, event: 'raised' | 'resolved'): boolean {
  if (!channel.enabled || rank(alert.severity) < rank(channel.minSeverity)) return false;
  if (event === 'resolved' && !channel.notifyResolved) return false;
  if (!channel.hotelIds.length) return true;
  return alert.hotelId !== null && channel.hotelIds.includes(alert.hotelId);
}

/** One line describing the alert, for chat tools and email subjects. */
export function alertText(alert: Alert | null, event: NotificationEvent): string {
  if (!alert) return 'Test notification from Hotel Launcher Enterprise. This channel works.';
  const where = [alert.hotelName, alert.deviceName].filter(Boolean).join(' · ');
  const head = event === 'resolved' ? `Resolved (${SEVERITY_LABEL[alert.severity]})` : SEVERITY_LABEL[alert.severity];
  return `${head}: ${where ? `${where}: ` : ''}${alert.message}`;
}

export function signature(secret: string, body: string): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

const DELIVER_JOB = 'notification.deliver';

/** A queued notification: the alert as it was when the event happened. */
interface DeliverJob {
  channelId: string;
  alert: Alert;
  event: 'raised' | 'resolved';
}

export class NotificationService {
  /** Waits before each attempt; the first is immediate. Tests shorten it (before start()). */
  retryDelaysMs = [0, 10_000, 60_000];
  private mailer: Transporter | null = null;

  constructor(private readonly repo = new MonitoringRepository()) {}

  settings(): NotificationSettings {
    return { emailConfigured: Boolean(env.SMTP_URL) };
  }

  // ---- Channels ----

  private visible(scope: HotelScope, hotelIds: string[]): boolean {
    return scope.all || (hotelIds.length > 0 && hotelIds.every((h) => canAccessHotel(scope, h)));
  }

  private async hydrate(rows: ChannelRow[]): Promise<NotificationChannel[]> {
    const ids = rows.map((r) => r.id);
    const [hotels, last] = await Promise.all([this.repo.channelHotels(ids), this.repo.lastDeliveries(ids)]);
    return rows.map((r) => {
      const d = last.get(r.id);
      return {
        id: r.id,
        name: r.name,
        kind: r.kind as NotificationChannelKind,
        url: r.url,
        secret: r.secret,
        emails: parseJson<string[]>(r.emails) ?? [],
        minSeverity: r.min_severity as AlertSeverity,
        hotels: hotels.get(r.id) ?? [],
        notifyResolved: Boolean(r.notify_resolved),
        enabled: Boolean(r.enabled),
        createdAt: toIsoRequired(r.created_at),
        updatedAt: toIsoRequired(r.updated_at),
        lastDelivery: d ? { status: d.status as 'sent' | 'failed', at: toIsoRequired(d.created_at), error: d.error } : null,
      };
    });
  }

  async list(scope: HotelScope): Promise<NotificationChannel[]> {
    const all = await this.hydrate(await this.repo.channels());
    return all.filter((c) => this.visible(scope, c.hotels.map((h) => h.id)));
  }

  private async findVisible(scope: HotelScope, id: string): Promise<NotificationChannel> {
    const row = await this.repo.channel(id);
    const channel = row && (await this.hydrate([row]))[0];
    if (!channel || !this.visible(scope, channel.hotels.map((h) => h.id))) throw Errors.notFound('Notification channel');
    return channel;
  }

  private async checkInput(actor: Actor, input: NotificationChannelInput): Promise<{ url: string | null; emails: string[]; hotelIds: string[] }> {
    const hotelIds = [...new Set(input.hotelIds)];
    if (!hotelIds.length && !actor.hotelScope.all) throw invalid('hotelIds', 'Choose the hotels this channel is for');
    const found = (await db('hotels').whereIn('id', hotelIds).select('id')) as { id: string }[];
    if (found.length !== hotelIds.length || hotelIds.some((h) => !canAccessHotel(actor.hotelScope, h))) throw invalid('hotelIds', 'One or more hotels do not exist or are outside your access');
    if (input.kind === 'webhook') {
      if (!input.url) throw invalid('url', 'Enter the webhook URL');
      return { url: input.url, emails: [], hotelIds };
    }
    if (!env.SMTP_URL) throw invalid('kind', 'Email is not set up on the server (SMTP_URL). Use a webhook, or ask the administrator to set it up.');
    const emails = [...new Set((input.emails ?? []).map((e) => e.toLowerCase()))];
    if (!emails.length) throw invalid('emails', 'Enter at least one address');
    return { url: null, emails, hotelIds };
  }

  async create(actor: Actor, input: NotificationChannelInput): Promise<NotificationChannel> {
    const { url, emails, hotelIds } = await this.checkInput(actor, input);
    const id = randomUUID();
    const now = nowIso();
    await db.transaction(async (trx) => {
      const repo = new MonitoringRepository(trx);
      await repo.insertChannel({
        id,
        name: input.name,
        kind: input.kind,
        url,
        secret: input.kind === 'webhook' ? randomBytes(24).toString('hex') : null,
        emails: JSON.stringify(emails),
        min_severity: input.minSeverity,
        notify_resolved: input.notifyResolved,
        enabled: input.enabled,
        created_by: actor.ctx.actorId,
        created_at: now,
        updated_at: now,
      });
      await repo.setChannelHotels(id, hotelIds);
      await auditService.record(actor.ctx, { action: 'notification.channel_create', entityType: 'notification_channel', entityId: id, metadata: { name: input.name, kind: input.kind, hotelIds } }, trx);
    });
    return this.findVisible(actor.hotelScope, id);
  }

  async update(actor: Actor, id: string, input: NotificationChannelInput): Promise<NotificationChannel> {
    const current = await this.findVisible(actor.hotelScope, id);
    if (input.kind !== current.kind) throw invalid('kind', 'The kind of a channel cannot change; add a new channel instead');
    const { url, emails, hotelIds } = await this.checkInput(actor, input);
    await db.transaction(async (trx) => {
      const repo = new MonitoringRepository(trx);
      await repo.updateChannel(id, {
        name: input.name,
        url,
        emails: JSON.stringify(emails),
        min_severity: input.minSeverity,
        notify_resolved: input.notifyResolved,
        enabled: input.enabled,
        updated_at: nowIso(),
      });
      await repo.setChannelHotels(id, hotelIds);
      await auditService.record(actor.ctx, { action: 'notification.channel_update', entityType: 'notification_channel', entityId: id, metadata: { name: input.name, enabled: input.enabled, hotelIds } }, trx);
    });
    return this.findVisible(actor.hotelScope, id);
  }

  /** A new signing key for a webhook; the receiver must be given it. */
  async rotateSecret(actor: Actor, id: string): Promise<NotificationChannel> {
    const current = await this.findVisible(actor.hotelScope, id);
    if (current.kind !== 'webhook') throw Errors.conflict('Only webhooks have a signing key');
    await db.transaction(async (trx) => {
      await new MonitoringRepository(trx).updateChannel(id, { secret: randomBytes(24).toString('hex'), updated_at: nowIso() });
      await auditService.record(actor.ctx, { action: 'notification.channel_rotate_secret', entityType: 'notification_channel', entityId: id }, trx);
    });
    return this.findVisible(actor.hotelScope, id);
  }

  async remove(actor: Actor, id: string): Promise<void> {
    const current = await this.findVisible(actor.hotelScope, id);
    await db.transaction(async (trx) => {
      await new MonitoringRepository(trx).deleteChannel(id);
      await auditService.record(actor.ctx, { action: 'notification.channel_delete', entityType: 'notification_channel', entityId: id, metadata: { name: current.name } }, trx);
    });
  }

  /** Sends a test message once and returns how it went. */
  async test(actor: Actor, id: string): Promise<NotificationDelivery> {
    const channel = await this.findVisible(actor.hotelScope, id);
    const row = await this.deliver(channel, null, 'test', [0]);
    return { ...this.toDelivery(row, channel.name, null) };
  }

  async deliveries(scope: HotelScope, limit: number, channelId?: string): Promise<NotificationDelivery[]> {
    const visible = (await this.list(scope)).map((c) => c.id);
    if (channelId && !visible.includes(channelId)) throw Errors.notFound('Notification channel');
    return (await this.repo.deliveries(visible, limit, channelId)).map((r) => this.toDelivery(r, r.channel_name, r.alert_message));
  }

  private toDelivery(r: DeliveryRow, channelName: string, alertMessage: string | null): NotificationDelivery {
    return {
      id: r.id,
      channelId: r.channel_id,
      channelName,
      alertId: r.alert_id,
      alertMessage,
      event: r.event as NotificationEvent,
      status: r.status as 'sent' | 'failed',
      attempts: Number(r.attempts),
      error: r.error,
      createdAt: toIso(r.created_at)!,
    };
  }

  purge(): Promise<number> {
    return this.repo.purgeDeliveries(new Date(Date.now() - DELIVERY_RETENTION_DAYS * 86_400_000).toISOString());
  }

  // ---- Sending ----

  /**
   * Sends alert notifications as alerts are raised and resolved, through the background job queue
   * so a slow webhook or mail server never holds up a heartbeat, and retries survive a restart.
   * Returns the unsubscribe function.
   */
  start(): () => void {
    jobQueue.define<DeliverJob>(DELIVER_JOB, {
      maxAttempts: this.retryDelaysMs.length,
      retryDelayMs: (attempt) => this.retryDelaysMs[attempt] ?? this.retryDelaysMs.at(-1) ?? 0,
      run: (job, ctx) => this.runDelivery(job, ctx),
    });
    const offRaised = eventBus.on('alert.raised', (a) => void this.dispatch(a, 'raised'));
    const offResolved = eventBus.on('alert.resolved', (a) => void this.dispatch(a, 'resolved'));
    return () => {
      offRaised();
      offResolved();
    };
  }

  /** Queues one delivery per channel that wants this alert event. */
  async dispatch(alert: Alert, event: 'raised' | 'resolved'): Promise<void> {
    try {
      const channels = (await this.hydrate(await this.repo.channels())).filter((c) => channelWants({ ...c, hotelIds: c.hotels.map((h) => h.id) }, alert, event));
      for (const c of channels) await jobQueue.enqueue<DeliverJob>(DELIVER_JOB, { channelId: c.id, alert, event });
    } catch (err) {
      logger.error({ err, alertId: alert.id }, 'Alert notification failed');
    }
  }

  /** One try of a queued delivery. The outcome is recorded once: on success, or after the last try. */
  private async runDelivery(job: DeliverJob, ctx: JobContext): Promise<void> {
    const row = await this.repo.channel(job.channelId);
    // Deleted or turned off since: nothing to send.
    if (!row || !row.enabled) return;
    const [channel] = await this.hydrate([row]);
    try {
      await this.send(channel!, job.alert, job.event);
    } catch (err) {
      const error = (err instanceof Error ? err.message : String(err)).slice(0, 500);
      if (!ctx.lastAttempt) throw err;
      await this.record(channel!, job.alert, job.event, ctx.attempt, error);
      throw err;
    }
    await this.record(channel!, job.alert, job.event, ctx.attempt, null);
  }

  /** Sends now, trying again after each delay; for tests sent from the web admin. */
  private async deliver(channel: NotificationChannel, alert: Alert | null, event: NotificationEvent, delays: number[]): Promise<DeliveryRow> {
    let error: string | null = null;
    let attempts = 0;
    for (const delay of delays) {
      if (delay) await new Promise((r) => setTimeout(r, delay).unref());
      attempts++;
      try {
        await this.send(channel, alert, event);
        error = null;
        break;
      } catch (err) {
        error = (err instanceof Error ? err.message : String(err)).slice(0, 500);
      }
    }
    return this.record(channel, alert, event, attempts, error);
  }

  private send(channel: NotificationChannel, alert: Alert | null, event: NotificationEvent): Promise<void> {
    return channel.kind === 'webhook' ? this.sendWebhook(channel, alert, event) : this.sendEmail(channel, alert, event);
  }

  private async record(channel: NotificationChannel, alert: Alert | null, event: NotificationEvent, attempts: number, error: string | null): Promise<DeliveryRow> {
    const row: DeliveryRow = { id: randomUUID(), channel_id: channel.id, alert_id: alert?.id ?? null, event, status: error ? 'failed' : 'sent', attempts, error, created_at: nowIso() };
    try {
      await this.repo.insertDelivery(row);
    } catch (err) {
      // The channel or alert was deleted meanwhile.
      logger.warn({ err, channelId: channel.id }, 'Could not record a notification delivery');
    }
    if (error) logger.warn({ channelId: channel.id, alertId: alert?.id, error }, 'Notification not delivered');
    return row;
  }

  private async sendWebhook(channel: NotificationChannel, alert: Alert | null, event: NotificationEvent): Promise<void> {
    const payload: WebhookPayload = { event, text: alertText(alert, event), alert, sentAt: nowIso() };
    const body = JSON.stringify(payload);
    const res = await fetch(channel.url!, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'user-agent': 'HotelLauncherEnterprise-Alerts/1.0',
        'x-hle-event': event,
        ...(channel.secret ? { 'x-hle-signature': signature(channel.secret, body) } : {}),
      },
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
    });
    await res.body?.cancel();
    if (!res.ok) throw new Error(`The webhook answered HTTP ${res.status}`);
  }

  private async sendEmail(channel: NotificationChannel, alert: Alert | null, event: NotificationEvent): Promise<void> {
    if (!env.SMTP_URL) throw new Error('Email is not set up on the server (SMTP_URL)');
    this.mailer ??= nodemailer.createTransport(env.SMTP_URL);
    const subject = alert ? alertText(alert, event) : 'Hotel Launcher test notification';
    const lines = [alertText(alert, event)];
    if (alert) {
      lines.push('', `Raised: ${alert.raisedAt}`);
      if (alert.resolvedAt) lines.push(`Resolved: ${alert.resolvedAt}`);
    }
    if (env.ADMIN_URL) lines.push('', `Alerts: ${env.ADMIN_URL.replace(/\/$/, '')}/alerts`);
    lines.push('', `You get this because of the notification channel "${channel.name}".`);
    await this.mailer.sendMail({ from: env.SMTP_FROM, to: channel.emails, subject, text: lines.join('\n') });
  }
}

export const notificationService = new NotificationService();
