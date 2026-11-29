import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import type { Express } from 'express';
import { SMTPServer } from 'smtp-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ALERT_RULE_DEFAULTS, type Alert, type DeviceRegistrationResponse, type Hotel, type MaintenanceWindow, type MonitoringOverview, type MonitoringRules, type NotificationChannel, type NotificationDelivery, type WebhookPayload } from '@hle/shared';
import { env } from '../src/config/env.js';
import { db } from '../src/database/knex.js';
import { deviceService } from '../src/services/device.service.js';
import { jobQueue } from '../src/services/job-queue.service.js';
import { median, monitoringService, isOutage } from '../src/services/monitoring.service.js';
import { alertText, channelWants, notificationService, signature } from '../src/services/notification.service.js';
import { ADMIN, auth, login, setupApp } from './helpers.js';

let app: Express;
let token: string;
let hotelA: Hotel;
let hotelB: Hotel;
const tvsA: DeviceRegistrationResponse[] = [];
let tvB: DeviceRegistrationResponse;
let stopNotifications: () => void;
let stopQueue: () => Promise<void>;

const received: { headers: IncomingHttpHeaders; body: string }[] = [];
let receiver: Server;
let receiverUrl: string;
let failingStatus = 0;

const api = () => request(app);
const MIN = 60_000;

async function enroll(hotel: Hotel, hardwareId: string) {
  const code = (await api().post(`/api/v1/hotels/${hotel.id}/enrollment-codes`).set(auth(token)).send({}).expect(201)).body.code as string;
  return (await api().post('/api/v1/devices/register').send({ enrollmentCode: code, hardwareId }).expect(201)).body as DeviceRegistrationResponse;
}
const beat = (tv: DeviceRegistrationResponse, metrics: Record<string, number> = {}) => deviceService.heartbeat(tv.deviceId, { metrics }, null);
const active = async (deviceOrHotel: { deviceId?: string; hotelId?: string }, type: string) =>
  ((await api().get('/api/v1/alerts').query({ status: 'active', ...deviceOrHotel }).set(auth(token)).expect(200)).body.data as Alert[]).filter((a) => a.type === type);
/** Waits for something the server does after answering (notifications). */
async function eventually<T>(fn: () => Promise<T | undefined> | T | undefined, ms = 5000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v !== undefined) return v;
    if (Date.now() > end) throw new Error('Timed out');
    await new Promise((r) => setTimeout(r, 25));
  }
}
const goOffline = async (tv: DeviceRegistrationResponse) => {
  await deviceService.markOffline(tv.deviceId);
};

beforeAll(async () => {
  app = await setupApp();
  token = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
  hotelA = (await api().post('/api/v1/hotels').set(auth(token)).send({ code: 'MON-A', name: 'Monitor A', timezone: 'UTC' }).expect(201)).body as Hotel;
  hotelB = (await api().post('/api/v1/hotels').set(auth(token)).send({ code: 'MON-B', name: 'Monitor B', timezone: 'UTC' }).expect(201)).body as Hotel;
  for (let i = 0; i < 4; i++) tvsA.push(await enroll(hotelA, `mon-tv-a-${String(i).padStart(4, '0')}`));
  tvB = await enroll(hotelB, 'mon-tv-b-0001');
  for (const tv of [...tvsA, tvB]) await beat(tv);
  receiver = createServer((req, res) => {
    let body = '';
    req.on('data', (c: Buffer) => (body += c.toString()));
    req.on('end', () => {
      received.push({ headers: req.headers, body });
      res.writeHead(failingStatus || 204).end();
    });
  });
  await new Promise<void>((r) => receiver.listen(0, '127.0.0.1', r));
  receiverUrl = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}/hook`;
  notificationService.retryDelaysMs = [0, 0];
  stopNotifications = notificationService.start();
  stopQueue = jobQueue.start({ pollMs: 50 });
});

afterAll(async () => {
  stopNotifications();
  await stopQueue();
  await new Promise((r) => receiver.close(r));
});

describe('Monitoring helpers', () => {
  it('computes medians, outages, channel matching and message text', () => {
    expect(median([])).toBeNull();
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(isOutage(2, 2, 30)).toBe(false);
    expect(isOutage(10, 3, 30)).toBe(true);
    expect(isOutage(10, 2, 30)).toBe(false);
    const alert = { id: 'a', hotelId: 'h1', hotelName: 'Harbour', deviceId: 'd', deviceName: 'Room 101 TV', type: 'device_offline', severity: 'warning', message: 'Offline for more than 10 minutes', status: 'open', details: null, raisedAt: '', acknowledgedAt: null, resolvedAt: null } as Alert;
    const channel = { enabled: true, minSeverity: 'warning' as const, hotelIds: [] as string[], notifyResolved: false };
    expect(channelWants(channel, alert, 'raised')).toBe(true);
    expect(channelWants(channel, alert, 'resolved')).toBe(false);
    expect(channelWants({ ...channel, minSeverity: 'critical' }, alert, 'raised')).toBe(false);
    expect(channelWants({ ...channel, hotelIds: ['h2'] }, alert, 'raised')).toBe(false);
    expect(channelWants({ ...channel, hotelIds: ['h1'] }, { ...alert, hotelId: null }, 'raised')).toBe(false);
    expect(channelWants({ ...channel, enabled: false }, alert, 'raised')).toBe(false);
    expect(alertText(alert, 'raised')).toBe('Warning: Harbour · Room 101 TV: Offline for more than 10 minutes');
    expect(alertText(alert, 'resolved')).toBe('Resolved (Warning): Harbour · Room 101 TV: Offline for more than 10 minutes');
  });
});

describe('Alert rules', () => {
  it('starts from the defaults and validates changes', async () => {
    const rules = (await api().get('/api/v1/monitoring/rules').set(auth(token)).expect(200)).body as MonitoringRules;
    expect(rules).toEqual({ defaults: ALERT_RULE_DEFAULTS, hotels: [] });
    const bad = await api().put('/api/v1/monitoring/rules/defaults').set(auth(token)).send({ ...ALERT_RULE_DEFAULTS, device_offline: { enabled: true, severity: 'warning', threshold: 0 } });
    expect(bad.status).toBe(422);
    expect((await api().put('/api/v1/monitoring/rules/defaults').set(auth(token)).send({ device_offline: ALERT_RULE_DEFAULTS.device_offline })).status).toBe(422);
  });

  it('applies hotel overrides to heartbeats and closes alerts when a rule is turned off', async () => {
    const hot = { enabled: true, severity: 'critical', threshold: 60 };
    const saved = (await api().put(`/api/v1/monitoring/rules/hotels/${hotelA.id}`).set(auth(token)).send({ device_high_temperature: hot }).expect(200)).body as MonitoringRules;
    expect(saved.hotels).toEqual([{ hotelId: hotelA.id, hotelName: 'Monitor A', overrides: { device_high_temperature: hot } }]);
    expect(await beat(tvsA[0]!, { temperatureC: 65 })).toBe('warning');
    expect(await beat(tvB, { temperatureC: 65 })).toBe('online');
    const [alert] = await active({ deviceId: tvsA[0]!.deviceId }, 'device_high_temperature');
    expect(alert).toMatchObject({ severity: 'critical', message: 'Temperature is 65 °C' });

    await api().put(`/api/v1/monitoring/rules/hotels/${hotelA.id}`).set(auth(token)).send({ device_high_temperature: { ...hot, enabled: false } }).expect(200);
    expect(await active({ deviceId: tvsA[0]!.deviceId }, 'device_high_temperature')).toEqual([]);
    expect(await beat(tvsA[0]!, { temperatureC: 65 })).toBe('online');
    // Clearing the overrides returns the hotel to the defaults.
    expect(((await api().put(`/api/v1/monitoring/rules/hotels/${hotelA.id}`).set(auth(token)).send({}).expect(200)).body as MonitoringRules).hotels).toEqual([]);
    await beat(tvsA[0]!);
  });

  it('keeps default rules to staff with every hotel', async () => {
    const roles = (await api().get('/api/v1/roles').set(auth(token))).body.data as { id: string; key: string }[];
    await api()
      .post('/api/v1/users')
      .set(auth(token))
      .send({ email: 'mon-b@hotel.test', fullName: 'Mon B', password: 'Strong-Password-9', roleIds: [roles.find((r) => r.key === 'hotel_admin')!.id], mustChangePassword: false, allHotels: false, hotelIds: [hotelB.id] })
      .expect(201);
    const scoped = (await login(app, 'mon-b@hotel.test', 'Strong-Password-9')).accessToken;
    expect((await api().put('/api/v1/monitoring/rules/defaults').set(auth(scoped)).send(ALERT_RULE_DEFAULTS)).status).toBe(403);
    expect((await api().put(`/api/v1/monitoring/rules/hotels/${hotelA.id}`).set(auth(scoped)).send({})).status).toBe(404);
    await api().put(`/api/v1/monitoring/rules/hotels/${hotelB.id}`).set(auth(scoped)).send({ device_low_storage: { enabled: false, severity: 'info', threshold: 5 } }).expect(200);
    await api().put(`/api/v1/monitoring/rules/hotels/${hotelB.id}`).set(auth(token)).send({}).expect(200);
    // A channel for every hotel is only for staff with every hotel.
    const own = await api().post('/api/v1/monitoring/notifications/channels').set(auth(scoped)).send({ name: 'All', kind: 'webhook', url: receiverUrl, minSeverity: 'warning', hotelIds: [], notifyResolved: true, enabled: true });
    expect(own.status).toBe(422);
  });
});

describe('Offline TVs, outages and maintenance', () => {
  it('raises offline alerts after the rule time and clears them when the TV is back', async () => {
    await goOffline(tvsA[1]!);
    expect(await monitoringService.evaluate(Date.now() + 5 * MIN)).toEqual({ offline: 0, outages: 0 });
    expect((await monitoringService.evaluate(Date.now() + 11 * MIN)).offline).toBe(1);
    const [alert] = await active({ deviceId: tvsA[1]!.deviceId }, 'device_offline');
    expect(alert).toMatchObject({ severity: 'warning', message: 'Offline for more than 10 minutes' });
    expect((await monitoringService.evaluate(Date.now() + 12 * MIN)).offline).toBe(0);
    await beat(tvsA[1]!);
    expect(await active({ deviceId: tvsA[1]!.deviceId }, 'device_offline')).toEqual([]);
  });

  it('raises one outage alert for a hotel with many TVs offline and clears it', async () => {
    await goOffline(tvsA[1]!);
    await goOffline(tvsA[2]!);
    await monitoringService.evaluate();
    const [outage] = await active({ hotelId: hotelA.id }, 'hotel_outage');
    expect(outage).toMatchObject({ severity: 'critical', deviceId: null, message: '2 of 4 TVs are offline (50%)' });
    expect((await monitoringService.evaluate()).outages).toBe(0);
    await beat(tvsA[1]!);
    await beat(tvsA[2]!);
    await monitoringService.evaluate();
    expect(await active({ hotelId: hotelA.id }, 'hotel_outage')).toEqual([]);
  });

  it('silences a hotel during maintenance', async () => {
    const now = Date.now();
    const post = (body: Record<string, unknown>) => api().post('/api/v1/monitoring/maintenance').set(auth(token)).send(body);
    expect((await post({ hotelId: hotelA.id, startsAt: new Date(now + MIN).toISOString(), endsAt: new Date(now).toISOString() })).status).toBe(422);
    expect((await post({ hotelId: hotelA.id, startsAt: new Date(now).toISOString(), endsAt: new Date(now + 15 * 86_400_000).toISOString() })).status).toBe(422);
    const later = (await post({ hotelId: hotelA.id, startsAt: new Date(now + 3_600_000).toISOString(), endsAt: new Date(now + 7_200_000).toISOString(), reason: 'Later' }).expect(201)).body as MaintenanceWindow;
    expect(later.active).toBe(false);
    const w = (await post({ hotelId: hotelA.id, startsAt: new Date(now - MIN).toISOString(), endsAt: new Date(now + 3_600_000).toISOString(), reason: 'Network work' }).expect(201)).body as MaintenanceWindow;
    expect(w).toMatchObject({ active: true, hotelName: 'Monitor A', reason: 'Network work' });

    await goOffline(tvsA[3]!);
    expect(await monitoringService.evaluate(Date.now() + 11 * MIN)).toEqual({ offline: 0, outages: 0 });
    const overview = (await api().get('/api/v1/monitoring/overview').set(auth(token)).expect(200)).body as MonitoringOverview;
    expect(overview.hotels.find((h) => h.hotelId === hotelA.id)?.maintenanceUntil).toBe(w.endsAt);

    // Deleting an upcoming window removes it; ending the running one lets alerts through again.
    await api().delete(`/api/v1/monitoring/maintenance/${later.id}`).set(auth(token)).expect(204);
    await api().delete(`/api/v1/monitoring/maintenance/${w.id}`).set(auth(token)).expect(204);
    const list = (await api().get('/api/v1/monitoring/maintenance').set(auth(token)).expect(200)).body as MaintenanceWindow[];
    expect(list.map((x) => x.id)).toEqual([w.id]);
    expect(list[0]!.active).toBe(false);
    expect((await api().delete(`/api/v1/monitoring/maintenance/${w.id}`).set(auth(token))).status).toBe(409);
    expect((await monitoringService.evaluate(Date.now() + 11 * MIN)).offline).toBe(1);
    await beat(tvsA[3]!);
  });
});

describe('Notifications', () => {
  let channel: NotificationChannel;

  it('signs webhook messages and sends a test', async () => {
    const bad = await api().post('/api/v1/monitoring/notifications/channels').set(auth(token)).send({ name: 'Ops', kind: 'webhook', url: 'ftp://x', minSeverity: 'warning', hotelIds: [], notifyResolved: true, enabled: true });
    expect(bad.status).toBe(422);
    channel = (await api()
      .post('/api/v1/monitoring/notifications/channels')
      .set(auth(token))
      .send({ name: 'Ops chat', kind: 'webhook', url: receiverUrl, minSeverity: 'warning', hotelIds: [hotelA.id], notifyResolved: true, enabled: true })
      .expect(201)).body as NotificationChannel;
    expect(channel.secret).toMatch(/^[0-9a-f]{48}$/);
    expect(channel.hotels).toEqual([{ id: hotelA.id, name: 'Monitor A' }]);
    received.length = 0;
    const test = (await api().post(`/api/v1/monitoring/notifications/channels/${channel.id}/test`).set(auth(token)).expect(200)).body as NotificationDelivery;
    expect(test).toMatchObject({ event: 'test', status: 'sent', attempts: 1, error: null });
    const msg = received[0]!;
    expect(msg.headers['x-hle-event']).toBe('test');
    expect(msg.headers['x-hle-signature']).toBe(signature(channel.secret!, msg.body));
    expect(JSON.parse(msg.body)).toMatchObject({ event: 'test', alert: null, text: expect.stringContaining('This channel works') });
  });

  it('sends raised and resolved alerts of its hotels and records failures', async () => {
    received.length = 0;
    await beat(tvsA[0]!, { temperatureC: 90 });
    const raised = await eventually(() => received.find((r) => JSON.parse(r.body).event === 'raised'));
    const payload = JSON.parse(raised.body) as WebhookPayload;
    expect(payload.alert).toMatchObject({ type: 'device_high_temperature', hotelName: 'Monitor A' });
    expect(payload.text).toBe(`Warning: Monitor A · ${payload.alert!.deviceName}: Temperature is 90 °C`);
    await beat(tvB, { temperatureC: 90 });
    await beat(tvsA[0]!);
    await eventually(() => received.find((r) => JSON.parse(r.body).event === 'resolved'));
    // Hotel B is not this channel's.
    expect(received.every((r) => (JSON.parse(r.body) as WebhookPayload).alert?.hotelId === hotelA.id)).toBe(true);
    await beat(tvB);

    failingStatus = 500;
    await beat(tvsA[0]!, { temperatureC: 91 });
    const failed = await eventually(async () => {
      const list = (await api().get('/api/v1/monitoring/notifications/deliveries').query({ channelId: channel.id }).set(auth(token)).expect(200)).body as NotificationDelivery[];
      return list.find((d) => d.status === 'failed');
    });
    failingStatus = 0;
    expect(failed).toMatchObject({ event: 'raised', attempts: 2, error: 'The webhook answered HTTP 500', alertMessage: 'Temperature is 91 °C' });
    const channels = (await api().get('/api/v1/monitoring/notifications/channels').set(auth(token)).expect(200)).body as NotificationChannel[];
    expect(channels.find((c) => c.id === channel.id)?.lastDelivery).toMatchObject({ status: 'failed' });
    await beat(tvsA[0]!);

    const rotated = (await api().post(`/api/v1/monitoring/notifications/channels/${channel.id}/rotate-secret`).set(auth(token)).expect(200)).body as NotificationChannel;
    expect(rotated.secret).not.toBe(channel.secret);
  });

  it('sends email through the configured SMTP server', async () => {
    const created = { name: 'Night manager', kind: 'email', emails: ['Night@Hotel.test'], minSeverity: 'info', hotelIds: [], notifyResolved: false, enabled: true };
    expect((await api().post('/api/v1/monitoring/notifications/channels').set(auth(token)).send(created)).status).toBe(422);
    const mails: { to: string[]; data: string }[] = [];
    const smtp = new SMTPServer({
      authOptional: true,
      disabledCommands: ['STARTTLS'],
      onData(stream, session, done) {
        let data = '';
        stream.on('data', (c: Buffer) => (data += c.toString()));
        stream.on('end', () => {
          mails.push({ to: session.envelope.rcptTo.map((r) => r.address), data });
          done();
        });
      },
    });
    await new Promise<void>((r) => smtp.listen(0, '127.0.0.1', r));
    env.SMTP_URL = `smtp://127.0.0.1:${(smtp.server.address() as AddressInfo).port}`;
    try {
      expect(((await api().get('/api/v1/monitoring/notifications/settings').set(auth(token)).expect(200)).body as { emailConfigured: boolean }).emailConfigured).toBe(true);
      const email = (await api().post('/api/v1/monitoring/notifications/channels').set(auth(token)).send(created).expect(201)).body as NotificationChannel;
      expect(email.emails).toEqual(['night@hotel.test']);
      expect(email.secret).toBeNull();
      const sent = (await api().post(`/api/v1/monitoring/notifications/channels/${email.id}/test`).set(auth(token)).expect(200)).body as NotificationDelivery;
      expect(sent.status).toBe('sent');
      expect(mails[0]!.to).toEqual(['night@hotel.test']);
      expect(mails[0]!.data).toContain('Subject: Hotel Launcher test notification');
      await api().delete(`/api/v1/monitoring/notifications/channels/${email.id}`).set(auth(token)).expect(204);
    } finally {
      env.SMTP_URL = undefined;
      await new Promise<void>((r) => smtp.close(() => r()));
    }
  });
});

describe('Overview', () => {
  it('summarises hotels, alert trends and time to resolve', async () => {
    const o = (await api().get('/api/v1/monitoring/overview').query({ days: 7 }).set(auth(token)).expect(200)).body as MonitoringOverview;
    expect(o.trend).toHaveLength(7);
    expect(o.trend.at(-1)!.day).toBe(new Date().toISOString().slice(0, 10));
    const a = o.hotels.find((h) => h.hotelId === hotelA.id)!;
    expect(a).toMatchObject({ hotelName: 'Monitor A', total: 4, offline: 0, maintenanceUntil: null });
    const offline = o.byType.find((t) => t.type === 'device_offline')!;
    expect(offline.raised).toBeGreaterThanOrEqual(2);
    expect(offline.active).toBe(0);
    expect(offline.medianMinutesToResolve).toBe(0);
    expect(o.noisiestDevices[0]!.alerts).toBeGreaterThanOrEqual(2);
    expect(o.trend.reduce((n, d) => n + d.info + d.warning + d.critical, 0)).toBeGreaterThan(0);
    const audit = (await api().get('/api/v1/audit-logs?pageSize=200').set(auth(token)).expect(200)).body as { data: { action: string }[] };
    expect(audit.data.map((x) => x.action)).toEqual(expect.arrayContaining(['monitoring.rules_update', 'maintenance.create', 'maintenance.delete', 'maintenance.end', 'notification.channel_create', 'notification.channel_rotate_secret', 'notification.channel_delete']));
    expect(await db('notification_deliveries').count({ n: '*' }).first()).toBeTruthy();
  });
});
