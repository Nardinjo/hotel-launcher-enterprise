/**
 * TV fleet simulator for development, demos and load testing.
 *
 * Enrolls virtual TVs through the real registration API with an enrollment code
 * created in the web admin, then keeps each one connected on the /device socket
 * and sends heartbeats with plausible, drifting health metrics. TVs answer remote
 * commands the way the launcher does: every third TV is not provisioned as device
 * owner, so restart and clear-app-data fail there with NOT_DEVICE_OWNER.
 *
 *   npm run simulate-tvs -w @hle/backend -- --code ABCDE-FGHJK --count 25
 *
 * Options:
 *   --server <url>      Backend base URL (default http://localhost:4000)
 *   --code <code>       Enrollment code (required)
 *   --count <n>         Number of TVs (default 10)
 *   --interval <sec>    Heartbeat interval override (default: what the server asks for)
 *   --prefix <text>     Hardware id prefix, keep it stable to re-use the same TVs (default sim)
 *   --hot <n>           Number of TVs that run hot and raise temperature alerts (default 1)
 *   --flaky <n>         Number of TVs that drop off and come back periodically (default 1)
 *   --history <days>    Days of guest viewing to upload at start, from the hotel's real channel
 *                       lineup and apps (default 7, 0 for none). TVs then upload a new session
 *                       every few minutes, the way the launcher's usage upload does.
 */
import { parseArgs } from 'node:util';
import { io, type Socket } from 'socket.io-client';
import type {
  CommandMessage,
  CommandResultMessage,
  DeviceChannelList,
  DeviceConfig,
  DeviceMetrics,
  DeviceRegistrationResponse,
  ManagementMode,
  UsageEventInput,
  UsageUploadResult,
} from '@hle/shared';
import { API_PREFIX, SOCKET_NAMESPACES, localClock } from '@hle/shared';

const { values } = parseArgs({
  options: {
    server: { type: 'string', default: 'http://localhost:4000' },
    code: { type: 'string' },
    count: { type: 'string', default: '10' },
    interval: { type: 'string' },
    prefix: { type: 'string', default: 'sim' },
    hot: { type: 'string', default: '1' },
    flaky: { type: 'string', default: '1' },
    history: { type: 'string', default: '7' },
  },
});

if (!values.code) {
  console.error('Missing --code. Create an enrollment code on a hotel in the web admin first.');
  process.exit(1);
}

const server = values.server!.replace(/\/$/, '');
const count = Number(values.count);
const hot = Number(values.hot);
const flaky = Number(values.flaky);
const historyDays = Number(values.history);
const MODELS = [
  ['Philips', '50HFL5114U'],
  ['Samsung', 'HG55BU800'],
  ['LG', '55UR762H'],
  ['Xiaomi', 'MiBox S'],
  ['TCL', '43P745'],
] as const;
const VERSIONS = ['1.0.0', '1.0.0', '1.0.0', '0.9.4'];
const ANDROID = [['12', 31], ['11', 30], ['13', 33], ['9', 28]] as const;

interface SimTv {
  index: number;
  reg: DeviceRegistrationResponse;
  socket: Socket;
  metrics: Required<Pick<DeviceMetrics, 'cpuPercent' | 'memoryUsedMb' | 'memoryTotalMb' | 'storageUsedMb' | 'storageTotalMb' | 'temperatureC' | 'uptimeSeconds'>> & DeviceMetrics;
  timer?: NodeJS.Timeout;
  mode: ManagementMode;
  volume: number;
  muted: boolean;
  screenOn: boolean;
}

const INSTALLED_APPS = ['com.hle.launcher', 'com.netflix.ninja', 'com.google.android.youtube.tv', 'com.amazon.amazonvideo.livingroom', 'com.spotify.tv.android'];
const LAUNCHER = 'com.hle.launcher';
const REBOOT_SECONDS = 20;

/** Runs a command against the simulated TV state, mirroring the launcher's CommandExecutor. */
function runCommand(tv: SimTv, cmd: CommandMessage): CommandResultMessage {
  const fail = (code: string, message: string): CommandResultMessage => ({ status: 'failed', code, message });
  const ok = (message: string): CommandResultMessage => ({ status: 'succeeded', message });
  const pkg = typeof cmd.payload.packageName === 'string' ? cmd.payload.packageName : '';
  switch (cmd.type) {
    case 'reload_config':
      return ok('Settings reloaded');
    case 'go_home':
      tv.metrics.foregroundApp = LAUNCHER;
      return ok('Home screen shown');
    case 'set_volume':
      tv.volume = Number(cmd.payload.level);
      tv.muted = false;
      return ok(`Volume set to ${tv.volume}%`);
    case 'mute':
      tv.muted = true;
      return ok('Muted');
    case 'unmute':
      tv.muted = false;
      return ok(`Unmuted, volume ${tv.volume}%`);
    case 'launch_app':
      if (!INSTALLED_APPS.includes(pkg)) return fail('APP_NOT_INSTALLED', `${pkg} is not installed`);
      tv.metrics.foregroundApp = pkg;
      return ok(`Opened ${pkg}`);
    case 'screen_off':
      if (tv.mode === 'standard') return fail('NOT_DEVICE_ADMIN', 'The launcher is not a device admin on this TV');
      tv.screenOn = false;
      return ok('Screen off');
    case 'screen_on':
      tv.screenOn = true;
      return ok('Screen on');
    case 'reboot':
      if (tv.mode !== 'device_owner') return fail('NOT_DEVICE_OWNER', 'Restarting needs the launcher to be the device owner');
      setTimeout(() => {
        tv.socket.disconnect();
        tv.metrics.uptimeSeconds = 0;
        setTimeout(() => tv.socket.connect(), REBOOT_SECONDS * 1000);
      }, 500);
      return ok('Restarting');
    case 'clear_app_data':
      if (tv.mode !== 'device_owner') return fail('NOT_DEVICE_OWNER', 'Clearing app data needs the launcher to be the device owner');
      if (!INSTALLED_APPS.includes(pkg) || pkg === LAUNCHER) return fail('APP_NOT_INSTALLED', `${pkg} is not installed`);
      return ok(`Cleared data of ${pkg}`);
    default:
      return fail('UNSUPPORTED', `Unknown command ${String(cmd.type)}`);
  }
}

const drift = (v: number, step: number, min: number, max: number) => Math.min(max, Math.max(min, v + (Math.random() * 2 - 1) * step));

async function register(i: number): Promise<DeviceRegistrationResponse> {
  const [manufacturer, model] = MODELS[i % MODELS.length]!;
  const [androidVersion, sdkInt] = ANDROID[i % ANDROID.length]!;
  const res = await fetch(`${server}${API_PREFIX}/devices/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      enrollmentCode: values.code,
      hardwareId: `${values.prefix}-${String(i + 1).padStart(4, '0')}`,
      serial: `SN${(100000 + i).toString(36).toUpperCase()}`,
      macAddress: `02:00:00:${((i >> 16) & 255).toString(16).padStart(2, '0')}:${((i >> 8) & 255).toString(16).padStart(2, '0')}:${(i & 255).toString(16).padStart(2, '0')}`,
      manufacturer,
      model,
      androidVersion,
      sdkInt,
      launcherVersion: VERSIONS[i % VERSIONS.length]!,
    }),
  });
  const body = (await res.json()) as DeviceRegistrationResponse & { error?: { message: string } };
  if (!res.ok) throw new Error(`TV ${i + 1}: ${res.status} ${body.error?.message ?? ''}`);
  return body;
}

function connect(tv: SimTv) {
  tv.socket.on('registered', ({ heartbeatIntervalSeconds }: { heartbeatIntervalSeconds: number }) => {
    const seconds = values.interval ? Number(values.interval) : heartbeatIntervalSeconds;
    clearInterval(tv.timer);
    const beat = () => {
      const m = tv.metrics;
      const isHot = tv.index < hot;
      m.cpuPercent = drift(m.cpuPercent, 8, 2, 95);
      m.memoryUsedMb = drift(m.memoryUsedMb, 60, 600, m.memoryTotalMb * 0.9);
      m.storageUsedMb = Math.min(m.storageTotalMb * 0.97, m.storageUsedMb + Math.random() * 2);
      m.temperatureC = isHot ? drift(Math.max(m.temperatureC, 70), 3, 72, 88) : drift(m.temperatureC, 1.5, 38, 62);
      m.uptimeSeconds += seconds;
      tv.socket.emit('heartbeat', { managementMode: tv.mode, metrics: { ...m, cpuPercent: Math.round(m.cpuPercent), temperatureC: Math.round(m.temperatureC * 10) / 10 } });
    };
    beat();
    tv.timer = setInterval(beat, seconds * 1000);
  });
  tv.socket.on('command', (cmd: CommandMessage, ack: (r: CommandResultMessage) => void) => {
    const result = runCommand(tv, cmd);
    console.log(`TV ${tv.index + 1}: ${cmd.type} ${JSON.stringify(cmd.payload)} -> ${result.status}${result.message ? ` (${result.message})` : ''}`);
    ack(result);
  });
  tv.socket.on('disconnect', () => clearInterval(tv.timer));
  tv.socket.on('connect_error', (err) => console.error(`TV ${tv.index + 1}: ${err.message}`));
}

/** Same numbers on every run for a TV and day, so re-running the simulator re-sends, not adds. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Evening-heavy viewing: how likely a guest starts watching at each hour of the day. */
const HOUR_WEIGHT = [1, 0.5, 0.2, 0.1, 0.1, 0.2, 0.6, 1.5, 2, 1.2, 0.8, 0.7, 0.9, 1, 0.8, 0.7, 0.9, 1.4, 2.4, 3.4, 4, 3.6, 2.6, 1.6];
const HOUR = 3_600_000;

interface Catalog {
  timezone: string;
  channels: DeviceChannelList['channels'];
  apps: { packageName: string; label: string }[];
}

async function deviceGet<T>(tv: SimTv, path: string): Promise<T> {
  const res = await fetch(`${server}${API_PREFIX}${path}`, { headers: { authorization: `Device ${tv.reg.deviceId}:${tv.reg.deviceSecret}` } });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return (await res.json()) as T;
}

async function catalog(tv: SimTv): Promise<Catalog> {
  const [lineup, config] = await Promise.all([deviceGet<DeviceChannelList>(tv, '/device/channels'), deviceGet<DeviceConfig>(tv, '/device/config')]);
  const apps = config.apps.map((a) => ({ packageName: a.packageName, label: a.label }));
  return { timezone: config.hotel?.timezone ?? 'UTC', channels: lineup.channels, apps };
}

/** Viewing sessions and app launches for one TV in one hour, generated from the hour's weight. */
function sessionsFor(tv: SimTv, cat: Catalog, hourStart: number): UsageEventInput[] {
  const rand = seeded(tv.index * 1_000_003 + Math.floor(hourStart / HOUR));
  const hour = Math.floor(localClock(cat.timezone, new Date(hourStart)).minute / 60);
  const events: UsageEventInput[] = [];
  const stamp = Math.floor(hourStart / HOUR).toString(36);
  if (cat.channels.length && rand() < HOUR_WEIGHT[hour]! / 6) {
    // Popular channels are watched more: pick with a bias towards the start of the lineup.
    const ch = cat.channels[Math.floor(Math.pow(rand(), 2.2) * cat.channels.length)]!;
    const start = hourStart + Math.floor(rand() * 50) * 60_000;
    events.push({ id: `${values.prefix}-${stamp}-c`, kind: 'channel', subject: ch.id, label: ch.name, startedAt: new Date(start).toISOString(), seconds: 300 + Math.floor(rand() * 5400) });
  }
  if (cat.apps.length && rand() < HOUR_WEIGHT[hour]! / 10) {
    const app = cat.apps[Math.floor(Math.pow(rand(), 1.6) * cat.apps.length)]!;
    events.push({ id: `${values.prefix}-${stamp}-a`, kind: 'app', subject: app.packageName, label: app.label, startedAt: new Date(hourStart + Math.floor(rand() * 59) * 60_000).toISOString(), seconds: 0 });
  }
  return events;
}

/** Uploads in batches the server accepts; returns how many events were new. */
async function uploadUsage(tv: SimTv, events: UsageEventInput[]): Promise<number> {
  let accepted = 0;
  for (let i = 0; i < events.length; i += 500) {
    const res = await fetch(`${server}${API_PREFIX}/device/usage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Device ${tv.reg.deviceId}:${tv.reg.deviceSecret}` },
      body: JSON.stringify({ events: events.slice(i, i + 500) }),
    });
    if (!res.ok) throw new Error(`usage upload: ${res.status}`);
    accepted += ((await res.json()) as UsageUploadResult).accepted;
  }
  return accepted;
}

/** Uploads past viewing, then every 5 minutes the hour that has just ended; repeats are ignored by id. */
async function simulateUsage(tvs: SimTv[]) {
  if (historyDays <= 0) return;
  let total = 0;
  const cats = new Map<number, Catalog>();
  for (const tv of tvs) {
    try {
      const cat = await catalog(tv);
      cats.set(tv.index, cat);
      const now = Date.now();
      const first = Math.floor((now - historyDays * 24 * HOUR) / HOUR) * HOUR;
      const events: UsageEventInput[] = [];
      // Sessions start within 50 minutes of their hour and last at most 95, so an hour three hours
      // back has ended.
      for (let h = first; h + 3 * HOUR <= now; h += HOUR) events.push(...sessionsFor(tv, cat, h));
      total += await uploadUsage(tv, events);
    } catch (err) {
      console.error(`TV ${tv.index + 1}: ${err instanceof Error ? err.message : err}`);
    }
  }
  const lineupSize = cats.get(0)?.channels.length ?? 0;
  console.log(`Uploaded ${total} new viewing sessions and app launches from the last ${historyDays} days (${lineupSize} channels in the lineup).`);
  setInterval(() => {
    const hourStart = Math.floor((Date.now() - 3 * HOUR) / HOUR) * HOUR;
    for (const tv of tvs) {
      const cat = cats.get(tv.index);
      if (cat) uploadUsage(tv, sessionsFor(tv, cat, hourStart)).catch((err: unknown) => console.error(`TV ${tv.index + 1}: ${err instanceof Error ? err.message : err}`));
    }
  }, 300_000).unref();
}

async function main() {
  console.log(`Enrolling ${count} simulated TVs on ${server} ...`);
  const tvs: SimTv[] = [];
  for (let i = 0; i < count; i++) {
    const reg = await register(i);
    const socket = io(`${server}${SOCKET_NAMESPACES.device}`, { transports: ['websocket'], auth: { deviceId: reg.deviceId, secret: reg.deviceSecret } });
    const memoryTotalMb = [2048, 3072, 4096][i % 3]!;
    const storageTotalMb = [8192, 16384, 32768][i % 3]!;
    const tv: SimTv = {
      index: i,
      reg,
      socket,
      metrics: {
        cpuPercent: 10 + Math.random() * 20,
        memoryTotalMb,
        memoryUsedMb: memoryTotalMb * (0.35 + Math.random() * 0.2),
        storageTotalMb,
        storageUsedMb: storageTotalMb * (0.3 + Math.random() * 0.4),
        temperatureC: 42 + Math.random() * 10,
        uptimeSeconds: Math.floor(Math.random() * 86400 * 3),
        networkType: i % 4 === 0 ? 'wifi' : 'ethernet',
        wifiRssi: i % 4 === 0 ? -55 - Math.floor(Math.random() * 20) : undefined,
        foregroundApp: LAUNCHER,
      },
      mode: i % 3 === 2 ? 'standard' : 'device_owner',
      volume: 25,
      muted: false,
      screenOn: true,
    };
    connect(tv);
    tvs.push(tv);
  }
  console.log(`${tvs.length} TVs enrolled to ${tvs[0]?.reg.hotelName ?? 'the hotel'} and connected. Ctrl+C to stop.`);
  await simulateUsage(tvs);

  // Flaky TVs drop off for 3 minutes every 6 minutes, long enough to be marked offline.
  for (const tv of tvs.slice(hot, hot + flaky)) {
    setInterval(() => {
      tv.socket.disconnect();
      setTimeout(() => tv.socket.connect(), 180_000);
    }, 360_000);
  }

  const stop = () => {
    for (const tv of tvs) { clearInterval(tv.timer); tv.socket.close(); }
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
