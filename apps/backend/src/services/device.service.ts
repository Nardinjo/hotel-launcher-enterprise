import { logger } from '../config/logger.js';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  DEVICE_MAX_TAGS,
  DEVICE_OFFLINE_AFTER_SECONDS,
  type AlertRuleSet,
  type AlertSeverity,
  type Device,
  type DeviceConfig,
  type DeviceHeartbeat,
  type DeviceMetrics,
  type DeviceRegistrationRequest,
  type DeviceRegistrationResponse,
  type DeviceEvent,
  type DeviceFacets,
  type DeviceHistory,
  type DeviceStatus,
  type Paginated,
  type BulkDeviceTagsRequest,
} from '@hle/shared';
import { db } from '../database/knex.js';
import { hotelGuestLanguages, hotelLogoUrl, toDevice, type DeviceListRow, type DeviceRow, type HotelRow } from '../models/fleet.model.js';
import { DeviceRepository, type DEVICE_SORT_COLUMNS, type DeviceListFilter } from '../repositories/device.repository.js';
import { DeviceHistoryRepository, type DeviceEventRow, type MetricSampleRow } from '../repositories/device-history.repository.js';
import { DeviceTagRepository } from '../repositories/device-tag.repository.js';
import { csvCell } from '../utils/csv.js';
import { EnrollmentRepository } from '../repositories/enrollment.repository.js';
import { HotelRepository } from '../repositories/hotel.repository.js';
import { TtlCache } from '../utils/ttl-cache.js';
import { StayRepository } from '../repositories/stay.repository.js';
import { RoomRepository } from '../repositories/room.repository.js';
import { eventBus } from '../realtime/event-bus.js';
import { Errors } from '../utils/errors.js';
import { nowIso, parseJson, toIso, toIsoRequired } from '../utils/time.js';
import { alertService, type AlertService } from './alert.service.js';
import { appService } from './app.service.js';
import { alertRules } from './alert-rules.js';
import { messageService } from './message.service.js';
import { mediaLibraryService } from './media-library.service.js';
import { otaService } from './ota.service.js';
import { IptvRepository } from '../repositories/iptv.repository.js';
import { ThemeRepository } from '../repositories/theme.repository.js';
import { resolveBranding } from './theme.service.js';
import { auditService } from './audit.service.js';
import { hashEnrollmentCode } from './enrollment.service.js';
import { assertHotelAccess, type HotelScope } from './hotel-scope.js';
import type { RequestContext } from './request-context.js';
import type { Actor } from './user.service.js';
import { secretBox } from '../security/secret-box.js';
import { wakeUpService } from './wake-up.service.js';
import { welcomeService } from './welcome.service.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const hashSecret = (secret: string) => createHash('sha256').update(secret).digest('hex');

interface HealthIssue {
  type: string;
  severity: AlertSeverity;
  message: string;
  details: Record<string, unknown>;
}

/** Evaluates heartbeat metrics against the enabled rules of the TV's hotel. */
export function evaluateHealth(m: DeviceMetrics, rules: AlertRuleSet): HealthIssue[] {
  const issues: HealthIssue[] = [];
  const temp = rules.device_high_temperature;
  if (temp.enabled && m.temperatureC !== undefined && m.temperatureC >= temp.threshold) {
    issues.push({ type: 'device_high_temperature', severity: temp.severity, message: `Temperature is ${m.temperatureC.toFixed(0)} °C`, details: { temperatureC: m.temperatureC, threshold: temp.threshold } });
  }
  const storage = rules.device_low_storage;
  if (storage.enabled && m.storageTotalMb && m.storageUsedMb !== undefined) {
    const freePct = ((m.storageTotalMb - m.storageUsedMb) / m.storageTotalMb) * 100;
    if (freePct < storage.threshold) {
      issues.push({ type: 'device_low_storage', severity: storage.severity, message: `Only ${freePct.toFixed(1)}% storage free`, details: { freePercent: freePct, threshold: storage.threshold } });
    }
  }
  const memory = rules.device_low_memory;
  if (memory.enabled && m.memoryTotalMb && m.memoryUsedMb !== undefined) {
    const freePct = ((m.memoryTotalMb - m.memoryUsedMb) / m.memoryTotalMb) * 100;
    if (freePct < memory.threshold) {
      issues.push({ type: 'device_low_memory', severity: memory.severity, message: `Only ${freePct.toFixed(1)}% memory free`, details: { freePercent: freePct, threshold: memory.threshold } });
    }
  }
  return issues;
}

export const HEALTH_ALERT_TYPES = ['device_high_temperature', 'device_low_storage', 'device_low_memory'];

/** How long TV changes are gathered before live web admins get them in one message. */
export const DEVICE_PUBLISH_WINDOW_MS = 1000;

/** Heartbeats are kept at most once per slot for charts. */
export const METRIC_SAMPLE_INTERVAL_MS = 5 * 60_000;
export const DEVICE_EXPORT_MAX_ROWS = 20_000;
const HISTORY_EVENT_LIMIT = 200;

const percent = (used: number | undefined, total: number | undefined) =>
  used !== undefined && total ? Math.round((used / total) * 1000) / 10 : null;

export function toMetricSample(deviceId: string, m: DeviceMetrics, at: number): MetricSampleRow {
  return {
    device_id: deviceId,
    taken_at: new Date(Math.floor(at / METRIC_SAMPLE_INTERVAL_MS) * METRIC_SAMPLE_INTERVAL_MS).toISOString(),
    cpu_percent: m.cpuPercent ?? null,
    memory_used_percent: percent(m.memoryUsedMb, m.memoryTotalMb),
    storage_used_percent: percent(m.storageUsedMb, m.storageTotalMb),
    temperature_c: m.temperatureC ?? null,
    wifi_rssi: m.wifiRssi ?? null,
  };
}

/**
 * The address to store after a heartbeat, or undefined to keep the stored one. The TV's own report
 * (its address on the hotel network) wins. The address the connection came from is the hotel's
 * internet address or the proxy's, so it only fills in an empty field, never replaces a real one.
 */
export function nextIpAddress(stored: string | null | undefined, reported: string | null | undefined, connectedFrom: string | null | undefined): string | undefined {
  const own = reported?.trim();
  if (own) return own === stored ? undefined : own;
  const from = connectedFrom?.trim();
  return !stored && from ? from : undefined;
}

const CONNECTED_AFTER: Record<string, boolean> = { online: true, offline: false, registered: false, re_enrolled: false };

/**
 * Share of [from, to] the TV was connected, from its connection events (oldest first) and the
 * last event before the window. Time before anything is known is left out; null when nothing is.
 */
export function computeAvailability(fromMs: number, toMs: number, before: string | null, events: { type: string; at: number }[]): number | null {
  let state: boolean | null = before === null ? null : (CONNECTED_AFTER[before] ?? null);
  let cursor = fromMs;
  let known = 0;
  let up = 0;
  for (const e of events) {
    const at = Math.min(Math.max(e.at, fromMs), toMs);
    if (state !== null) {
      known += at - cursor;
      if (state) up += at - cursor;
    }
    cursor = at;
    state = CONNECTED_AFTER[e.type] ?? state;
  }
  if (state !== null) {
    known += toMs - cursor;
    if (state) up += toMs - cursor;
  }
  return known > 0 ? Math.round((up / known) * 1000) / 10 : null;
}

function toDeviceEvent(row: DeviceEventRow): DeviceEvent {
  return { id: String(row.id), type: row.type, occurredAt: toIsoRequired(row.occurred_at), details: parseJson<Record<string, unknown>>(row.details) };
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** What every TV of a hotel gets alike: loaded once per hotel, not once per TV. */
interface HotelConfig {
  row: HotelRow;
  hotel: NonNullable<DeviceConfig['hotel']>;
  branding: DeviceConfig['branding'];
  apps: DeviceConfig['apps'];
  iptv: DeviceConfig['iptv'];
  welcome: DeviceConfig['welcome'];
}

/**
 * Hotel parts of TV settings. Dropped when the hotel's TVs are told to reload (every change to
 * what they show sends that notice), and after HOTEL_CONFIG_TTL_MS in any case.
 */
export const HOTEL_CONFIG_TTL_MS = 60_000;
const hotelConfigCache = new TtlCache<string, HotelConfig | null>(HOTEL_CONFIG_TTL_MS);
eventBus.on('device.config_changed', ({ hotelId, deviceId }) => {
  if (hotelId) hotelConfigCache.delete(hotelId);
  else if (!deviceId) hotelConfigCache.clear();
});

async function loadHotelConfig(hotelId: string): Promise<HotelConfig | null> {
  const row = await new HotelRepository().findById(hotelId);
  if (!row) return null;
  const [theme, apps, lineup, welcome] = await Promise.all([
    new ThemeRepository().publishedForHotel(row.id),
    appService.forHotel(row.id),
    new IptvRepository().lineupForHotel(row.id),
    welcomeService.forDevice(row),
  ]);
  return {
    row,
    hotel: {
      id: row.id,
      name: row.name,
      timezone: row.timezone,
      phone: row.phone,
      defaultLanguage: row.default_language,
      guestLanguages: hotelGuestLanguages(row),
      welcomeMessages: parseJson<Record<string, string>>(row.welcome_messages) ?? {},
      checkInTime: row.check_in_time,
      checkOutTime: row.check_out_time,
      wifiSsid: row.wifi_ssid,
      wifiPassword: secretBox.open(row.wifi_password),
      logoUrl: hotelLogoUrl(row),
      accentColor: row.accent_color,
    },
    branding: resolveBranding(row, theme),
    apps,
    iptv: lineup ? { lineupId: lineup.id, version: lineup.version, channelCount: Number(lineup.channel_count), guideUpdatedAt: toIso(lineup.guide_imported_at) } : null,
    welcome,
  };
}

export class DeviceService {
  constructor(
    private readonly devices = new DeviceRepository(),
    private readonly alerts: AlertService = alertService,
  ) {}

  private async hydrate(rows: DeviceListRow[]): Promise<Device[]> {
    const tags = await new DeviceTagRepository().forDevices(rows.map((r) => r.id));
    return rows.map((r) => toDevice(r, tags.get(r.id) ?? []));
  }

  private readonly toPublish = new Set<string>();
  private publishTimer: NodeJS.Timeout | null = null;

  /**
   * Tells live web admins a TV changed. Changes are gathered for DEVICE_PUBLISH_WINDOW_MS and sent
   * as one batch: a fleet's heartbeats become one query and one socket message a second, not one
   * per heartbeat.
   */
  publish(id: string): void {
    this.toPublish.add(id);
    this.publishTimer ??= setTimeout(() => void this.flushPublished(), DEVICE_PUBLISH_WINDOW_MS).unref();
  }

  /** Sends the gathered changes now. */
  async flushPublished(): Promise<void> {
    if (this.publishTimer) clearTimeout(this.publishTimer);
    this.publishTimer = null;
    const ids = [...this.toPublish];
    this.toPublish.clear();
    if (!ids.length) return;
    try {
      const devices = await this.hydrate(await this.devices.findDetailedMany(ids));
      if (devices.length) eventBus.emit('devices.updated', devices);
    } catch (err) {
      logger.error({ err, devices: ids.length }, 'Publishing device changes failed');
    }
  }

  /** Loads a device the actor may see, or 404. */
  private async visible(scope: HotelScope, id: string): Promise<DeviceRow> {
    const row = await this.devices.findById(id);
    if (!row) throw Errors.notFound('Device');
    assertHotelAccess(scope, row.hotel_id, 'Device');
    return row;
  }

  async register(input: DeviceRegistrationRequest, ctx: RequestContext): Promise<DeviceRegistrationResponse> {
    const tokens = new EnrollmentRepository();
    const token = await tokens.findByHash(hashEnrollmentCode(input.enrollmentCode));
    const fail = async (reason: string) => {
      await auditService.recordSafe(ctx, { action: 'device.register', outcome: 'failure', actorEmail: null, metadata: { reason, hardwareId: input.hardwareId } });
      return Errors.unauthorized('Enrollment code is invalid or expired', 'INVALID_ENROLLMENT_CODE');
    };
    if (!token) throw await fail('unknown_code');
    const now = nowIso();
    const hotel = await new HotelRepository().findById(token.hotel_id);
    if (!hotel) throw await fail('hotel_missing');

    const secret = randomBytes(32).toString('base64url');
    const existing = await this.devices.findByHardwareId(input.hardwareId);
    const deviceId = existing?.id ?? randomUUID();
    const facts = {
      serial: input.serial ?? '',
      mac_address: input.macAddress ?? '',
      manufacturer: input.manufacturer ?? '',
      model: input.model ?? '',
      android_version: input.androidVersion ?? '',
      sdk_int: input.sdkInt ?? 0,
      launcher_version: input.launcherVersion ?? '',
      launcher_version_code: input.launcherVersionCode ?? null,
      ip_address: ctx.ipAddress ?? '',
    };

    const exhausted = Symbol('exhausted');
    const outcome = await db.transaction(async (trx) => {
      if (!(await tokens.withTransaction(trx).consume(token.id, now))) return exhausted;
      const repo = this.devices.withTransaction(trx);
      if (existing) {
        // Re-enrolment (factory reset, new launcher install): keep history, issue a new secret.
        await repo.update(deviceId, {
          ...facts,
          secret_hash: hashSecret(secret),
          hotel_id: hotel.id,
          room_id: existing.hotel_id === hotel.id ? existing.room_id : null,
          status: 'offline',
          updated_at: now,
        });
      } else {
        await repo.insert({
          id: deviceId,
          hotel_id: hotel.id,
          room_id: null,
          name: [input.manufacturer, input.model].filter(Boolean).join(' ') || 'Android TV',
          hardware_id: input.hardwareId,
          secret_hash: hashSecret(secret),
          ...facts,
          status: 'offline',
          metrics: null,
          last_seen_at: null,
          registered_at: now,
          updated_at: now,
        });
      }
      await new DeviceHistoryRepository(trx).addEvent(deviceId, existing ? 're_enrolled' : 'registered', now, { hotelId: hotel.id, model: facts.model });
      await auditService.record(
        { ...ctx, actorId: null, actorEmail: null },
        { action: 'device.register', entityType: 'device', entityId: deviceId, metadata: { hotelId: hotel.id, enrollmentTokenId: token.id, reEnrolled: Boolean(existing), model: facts.model } },
        trx,
      );
      return deviceId;
    });
    // Audit the failure outside the transaction: SQLite has a single connection.
    if (outcome === exhausted) throw await fail('exhausted_or_expired');
    if (existing) eventBus.emit('device.revoked', { deviceId });
    this.publish(deviceId);
    return { deviceId, deviceSecret: secret, hotelId: hotel.id, hotelName: hotel.name };
  }

  /** Verifies a device's credentials. Returns null when they don't match. */
  async authenticate(deviceId: string, secret: string): Promise<DeviceRow | null> {
    if (!UUID_RE.test(deviceId)) return null;
    const row = await this.devices.findById(deviceId);
    if (!row) return null;
    const a = Buffer.from(row.secret_hash, 'hex');
    const b = Buffer.from(hashSecret(secret), 'hex');
    return a.length === b.length && timingSafeEqual(a, b) ? row : null;
  }

  async heartbeat(deviceId: string, payload: DeviceHeartbeat, ipAddress: string | null): Promise<DeviceStatus> {
    const row = await this.devices.findById(deviceId);
    if (!row) throw Errors.notFound('Device');
    const issues = evaluateHealth(payload.metrics, await alertRules.forHotel(row.hotel_id));
    const status: DeviceStatus = issues.length ? 'warning' : 'online';
    const wasOffline = row.status === 'offline';
    const now = Date.now();
    const history = new DeviceHistoryRepository();
    if (wasOffline) await history.addEvent(deviceId, 'online', new Date(now).toISOString());
    // The TV is known by its id and secret, never by its address: hotel routers hand out addresses
    // (DHCP) and may give it another one at any time. The address it reports is just kept current.
    const newIp = nextIpAddress(row.ip_address, payload.ipAddress, ipAddress);
    if (newIp !== undefined && row.ip_address && newIp !== row.ip_address) {
      await history.addEvent(deviceId, 'address_changed', new Date(now).toISOString(), { from: row.ip_address, to: newIp });
    }
    await history.addSample(toMetricSample(deviceId, payload.metrics, now));
    await this.devices.update(deviceId, {
      status,
      metrics: payload.metrics,
      last_seen_at: new Date(now).toISOString(),
      updated_at: new Date(now).toISOString(),
      ...(payload.launcherVersion ? { launcher_version: payload.launcherVersion } : {}),
      ...(payload.launcherVersionCode !== undefined ? { launcher_version_code: payload.launcherVersionCode } : {}),
      ...(payload.managementMode ? { management_mode: payload.managementMode } : {}),
      ...(newIp !== undefined ? { ip_address: newIp } : {}),
    });
    await this.alerts.syncDevice(row.hotel_id, deviceId, HEALTH_ALERT_TYPES, issues);
    if (wasOffline) {
      await this.alerts.resolveForDevice(deviceId, 'device_offline');
      eventBus.emit('device.online', { deviceId, hotelId: row.hotel_id });
    }
    if (payload.launcherVersionCode !== undefined && payload.launcherVersionCode !== (row.launcher_version_code == null ? null : Number(row.launcher_version_code))) {
      await otaService.launcherChanged(deviceId);
    }
    this.publish(deviceId);
    return status;
  }

  async markOffline(deviceId: string): Promise<void> {
    const row = await this.devices.findById(deviceId);
    if (!row || row.status === 'offline') return;
    const now = nowIso();
    await this.devices.update(deviceId, { status: 'offline', updated_at: now });
    await new DeviceHistoryRepository().addEvent(deviceId, 'offline', now);
    eventBus.emit('device.offline', { deviceId, hotelId: row.hotel_id });
    this.publish(deviceId);
  }

  /** Marks devices offline whose heartbeats stopped without a clean disconnect. */
  async sweepStale(): Promise<number> {
    const cutoff = new Date(Date.now() - DEVICE_OFFLINE_AFTER_SECONDS * 1000).toISOString();
    const stale = await this.devices.findStale(cutoff);
    for (const d of stale) await this.markOffline(d.id);
    return stale.length;
  }

  list(scope: HotelScope, filter: DeviceListFilter, page: { page: number; pageSize: number }, sort: keyof typeof DEVICE_SORT_COLUMNS, order: 'asc' | 'desc'): Promise<Paginated<Device>> {
    return this.devices.list(scope, filter, page, sort, order, (rows) => this.hydrate(rows));
  }

  async get(scope: HotelScope, id: string): Promise<Device> {
    const row = await this.devices.findDetailed(id);
    if (!row) throw Errors.notFound('Device');
    assertHotelAccess(scope, row.hotel_id, 'Device');
    return (await this.hydrate([row]))[0]!;
  }

  /** Health samples, connection events and availability over the last `hours`. */
  async history(scope: HotelScope, id: string, hours: number): Promise<DeviceHistory> {
    await this.visible(scope, id);
    const toMs = Date.now();
    const fromMs = toMs - hours * 3_600_000;
    const from = new Date(fromMs).toISOString();
    const repo = new DeviceHistoryRepository();
    const [samples, events, connection, before] = await Promise.all([
      repo.samples(id, from),
      repo.eventsSince(id, from, HISTORY_EVENT_LIMIT),
      repo.connectionEvents(id, from),
      repo.lastConnectionEventBefore(id, from),
    ]);
    return {
      from,
      to: new Date(toMs).toISOString(),
      samples: samples.map((s) => ({
        takenAt: toIsoRequired(s.taken_at),
        cpuPercent: num(s.cpu_percent),
        memoryUsedPercent: num(s.memory_used_percent),
        storageUsedPercent: num(s.storage_used_percent),
        temperatureC: num(s.temperature_c),
        wifiRssi: num(s.wifi_rssi),
      })),
      events: events.map(toDeviceEvent),
      availabilityPercent: computeAvailability(
        fromMs,
        toMs,
        before?.type ?? null,
        connection.map((e) => ({ type: e.type, at: new Date(toIsoRequired(e.occurred_at)).getTime() })),
      ),
    };
  }

  async facets(scope: HotelScope, hotelId?: string): Promise<DeviceFacets> {
    if (hotelId) assertHotelAccess(scope, hotelId);
    return this.devices.facets(scope, hotelId);
  }

  async exportCsv(scope: HotelScope, filter: DeviceListFilter): Promise<string> {
    const rows = await this.hydrate(await this.devices.all(scope, filter, DEVICE_EXPORT_MAX_ROWS));
    const header = ['name', 'hotel', 'room', 'status', 'last_seen', 'manufacturer', 'model', 'android_version', 'launcher_version', 'serial', 'mac_address', 'ip_address', 'hardware_id', 'tags', 'registered'];
    const lines = [header.join(',')];
    for (const d of rows) {
      lines.push(
        [d.name, d.hotelName ?? '', d.roomNumber ?? '', d.status, d.lastSeenAt ?? '', d.manufacturer, d.model, d.androidVersion, d.launcherVersion, d.serial, d.macAddress, d.ipAddress, d.hardwareId, d.tags.join(' '), d.registeredAt]
          .map(csvCell)
          .join(','),
      );
    }
    return lines.join('\r\n') + '\r\n';
  }

  async setTags(actor: Actor, id: string, tags: string[]): Promise<Device> {
    await this.visible(actor.hotelScope, id);
    const next = [...new Set(tags)].sort();
    const current = (await new DeviceTagRepository().forDevices([id])).get(id) ?? [];
    if (next.join(',') !== current.join(',')) {
      await db.transaction(async (trx) => {
        await new DeviceTagRepository(trx).set(id, next);
        await auditService.record(actor.ctx, { action: 'device.tags', entityType: 'device', entityId: id, metadata: { from: current, to: next } }, trx);
      });
      this.publish(id);
      // Signage schedules and update campaigns pick TVs by tag.
      eventBus.emit('device.config_changed', { deviceId: id });
    }
    return this.get(actor.hotelScope, id);
  }

  async bulkTags(actor: Actor, input: BulkDeviceTagsRequest): Promise<{ updated: number }> {
    const ids = [...new Set(input.deviceIds)];
    const visible = await this.devices.visibleIds(actor.hotelScope, ids);
    if (visible.length !== ids.length) throw Errors.validation([{ path: 'deviceIds', message: 'One or more TVs do not exist or are outside your hotels' }]);
    const add = [...new Set(input.add ?? [])];
    const remove = [...new Set(input.remove ?? [])].filter((t) => !add.includes(t));
    const tags = new DeviceTagRepository();
    if (add.length) {
      const over = [...(await tags.countsAfterAdd(ids, add)).values()].some((n) => n > DEVICE_MAX_TAGS);
      if (over) throw Errors.validation([{ path: 'add', message: `A TV can have at most ${DEVICE_MAX_TAGS} tags` }]);
    }
    await db.transaction(async (trx) => {
      const repo = new DeviceTagRepository(trx);
      await repo.add(ids, add);
      await repo.remove(ids, remove);
      await auditService.record(actor.ctx, { action: 'device.bulk_tags', entityType: 'device', metadata: { devices: ids.length, deviceIds: ids.slice(0, 50), add, remove } }, trx);
    });
    for (const id of ids) {
      this.publish(id);
      eventBus.emit('device.config_changed', { deviceId: id });
    }
    return { updated: ids.length };
  }

  /**
   * A new TV takes over a broken one: it gets the old TV's name, room and tags, and the old TV is
   * removed so its credentials stop working.
   */
  async replace(actor: Actor, id: string, replacementId: string): Promise<Device> {
    if (id === replacementId) throw Errors.validation([{ path: 'replacementId', message: 'Choose a different TV as the replacement' }]);
    const old = await this.visible(actor.hotelScope, id);
    const replacement = await this.visible(actor.hotelScope, replacementId);
    if (replacement.hotel_id !== old.hotel_id) throw Errors.validation([{ path: 'replacementId', message: 'The replacement must be enrolled to the same hotel' }]);
    const oldTags = (await new DeviceTagRepository().forDevices([id])).get(id) ?? [];
    const now = nowIso();
    await db.transaction(async (trx) => {
      const repo = this.devices.withTransaction(trx);
      await repo.delete(id);
      await repo.update(replacementId, { name: old.name, room_id: old.room_id, updated_at: now });
      await new DeviceTagRepository(trx).add([replacementId], oldTags);
      await new DeviceHistoryRepository(trx).addEvent(replacementId, 'replaced', now, { replacedName: old.name, replacedHardwareId: old.hardware_id, replacedModel: old.model });
      await auditService.record(
        actor.ctx,
        { action: 'device.replace', entityType: 'device', entityId: replacementId, metadata: { replacedId: id, replacedName: old.name, replacedHardwareId: old.hardware_id, roomId: old.room_id } },
        trx,
      );
    });
    eventBus.emit('device.revoked', { deviceId: id });
    eventBus.emit('device.offline', { deviceId: id, hotelId: old.hotel_id });
    this.publish(replacementId);
    eventBus.emit('device.config_changed', { deviceId: replacementId });
    return this.get(actor.hotelScope, replacementId);
  }

  /** Everything the TV needs to render its guest home screen. */
  async config(deviceId: string, loaded?: DeviceRow): Promise<DeviceConfig> {
    const device = loaded?.id === deviceId ? loaded : await this.devices.findById(deviceId);
    if (!device) throw Errors.notFound('Device');
    const shared = device.hotel_id ? await hotelConfigCache.get(device.hotel_id, () => loadHotelConfig(device.hotel_id!)) : null;
    const hotel = shared?.row;
    const room = device.room_id ? await new RoomRepository().findById(device.room_id) : undefined;
    const stay = room ? await new StayRepository().findOpen(room.id) : undefined;
    const tags = (await new DeviceTagRepository().forDevices([device.id])).get(device.id) ?? [];
    return {
      device: { id: device.id, name: device.name },
      hotel: shared?.hotel ?? null,
      room: room ? { id: room.id, number: room.number, floor: room.floor } : null,
      guest: stay
        ? { name: stay.guest_name, language: stay.language, departureDate: stay.departure_date, stayId: stay.id, returning: Boolean(shared?.welcome?.returning) && (await new StayRepository().hasEarlierStay(stay)) }
        : null,
      branding: shared?.branding ?? resolveBranding(null, undefined),
      welcome: shared?.welcome ?? null,
      wakeUpAlarm: await wakeUpService.forDevice(device, hotel, Boolean(shared?.welcome?.alarm)),
      apps: shared?.apps ?? [],
      ota: await otaService.forDevice(device.id, { device, tags }),
      messages: await messageService.forDevice(device.id, {
        guestName: stay?.guest_name ?? null,
        guestLanguage: stay?.language ?? null,
        roomNumber: room?.number ?? null,
        defaultLanguage: hotel?.default_language ?? null,
      }),
      media: hotel ? await mediaLibraryService.forDevice(hotel, tags) : [],
      iptv: shared?.iptv ?? null,
      generatedAt: nowIso(),
    };
  }

  async update(actor: Actor, id: string, input: { name?: string; roomId?: string | null }): Promise<Device> {
    const existing = await this.devices.findById(id);
    if (!existing) throw Errors.notFound('Device');
    assertHotelAccess(actor.hotelScope, existing.hotel_id, 'Device');
    const patch: Partial<DeviceRow> = {};
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    if (input.name !== undefined && input.name !== existing.name) {
      patch.name = input.name;
      changes.name = { from: existing.name, to: input.name };
    }
    if (input.roomId !== undefined && input.roomId !== existing.room_id) {
      if (input.roomId !== null) {
        const room = await new RoomRepository().findById(input.roomId);
        if (!room || room.hotel_id !== existing.hotel_id) throw Errors.validation([{ path: 'roomId', message: "Room does not belong to this TV's hotel" }]);
      }
      patch.room_id = input.roomId;
      changes.roomId = { from: existing.room_id, to: input.roomId };
    }
    if (Object.keys(changes).length) {
      await db.transaction(async (trx) => {
        await this.devices.withTransaction(trx).update(id, { ...patch, updated_at: nowIso() });
        await auditService.record(actor.ctx, { action: 'device.update', entityType: 'device', entityId: id, metadata: { changes } }, trx);
      });
      this.publish(id);
      eventBus.emit('device.config_changed', { deviceId: id });
    }
    return this.get(actor.hotelScope, id);
  }

  async delete(actor: Actor, id: string): Promise<void> {
    const existing = await this.devices.findById(id);
    if (!existing) throw Errors.notFound('Device');
    assertHotelAccess(actor.hotelScope, existing.hotel_id, 'Device');
    await db.transaction(async (trx) => {
      await this.devices.withTransaction(trx).delete(id);
      await auditService.record(actor.ctx, { action: 'device.delete', entityType: 'device', entityId: id, metadata: { name: existing.name, hotelId: existing.hotel_id, hardwareId: existing.hardware_id } }, trx);
    });
    eventBus.emit('device.revoked', { deviceId: id });
    eventBus.emit('device.offline', { deviceId: id, hotelId: existing.hotel_id });
  }
}

export const deviceService = new DeviceService();
