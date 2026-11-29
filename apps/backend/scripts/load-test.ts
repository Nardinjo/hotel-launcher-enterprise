/**
 * Load test against a running backend: many TVs at once, measured end to end.
 *
 * Signs in as an administrator, makes (or reuses) a "Load test" hotel with an enrollment code,
 * enrolls the TVs through the real API, keeps them connected on the /device socket and has
 * every one send heartbeats, while a web admin listens on the fleet socket. Then every TV
 * fetches its home screen settings at the same moment (what happens after a hotel-wide change),
 * twice, the second time revalidating with the ETag it got. Finally it times the busiest web
 * admin reads. Prints percentiles; --out also writes them as JSON.
 *
 *   HLE_ADMIN_PASSWORD=... npm run load-test -w @hle/backend -- --email admin@hotel.local --count 300
 *
 * Options:
 *   --server <url>      Backend base URL (default http://localhost:4000)
 *   --email <email>     Administrator to sign in as (password from HLE_ADMIN_PASSWORD)
 *   --count <n>         TVs (default 200)
 *   --duration <sec>    Length of the heartbeat phase (default 30)
 *   --interval <sec>    Seconds between heartbeats of one TV (default 5, faster than real TVs on purpose)
 *   --prefix <text>     Hardware id prefix; the same prefix re-uses the same TVs (default load)
 *   --out <file>        Also write the results as JSON
 *
 * Pass/fail limits, for the stress test in CI (exit code 1 when any is missed):
 *   --check                          No failed heartbeat, settings fetch or admin read, and every revalidation answered 304
 *   --max-heartbeat-p95 <ms>         Heartbeat acknowledgement
 *   --max-settings-p95 <ms>          Every TV fetching its settings at once
 *   --max-read-p95 <ms>              Each web admin read
 *   --max-admin-messages <n>         Socket messages a second to a watching web admin while TVs send heartbeats
 *
 * Enrolled TVs are kept in load-test-tvs.json in the system temp folder and re-used by the next
 * run with the same server and prefix, so repeated runs stay within the enrolment rate limit.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { io, type Socket } from 'socket.io-client';
import type { DeviceRegistrationResponse, Hotel, Paginated } from '@hle/shared';
import { API_PREFIX, SOCKET_NAMESPACES } from '@hle/shared';
import { AdminClient } from './lib/admin-client.js';
import { connectDeviceSocket, deviceAuthorization, registerTv } from './lib/tv-client.js';

const { values } = parseArgs({
  options: {
    server: { type: 'string', default: 'http://localhost:4000' },
    email: { type: 'string' },
    count: { type: 'string', default: '200' },
    duration: { type: 'string', default: '30' },
    interval: { type: 'string', default: '5' },
    prefix: { type: 'string', default: 'load' },
    out: { type: 'string' },
    check: { type: 'boolean', default: false },
    'max-heartbeat-p95': { type: 'string' },
    'max-settings-p95': { type: 'string' },
    'max-read-p95': { type: 'string' },
    'max-admin-messages': { type: 'string' },
  },
});

const server = values.server!.replace(/\/$/, '');
const count = Number(values.count);
const duration = Number(values.duration);
const interval = Number(values.interval);
const password = process.env.HLE_ADMIN_PASSWORD;
if (!values.email || !password) {
  console.error('Pass --email and set HLE_ADMIN_PASSWORD for an administrator without two-step sign-in.');
  process.exit(1);
}

interface Summary {
  count: number;
  failed: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
}

function summarize(ms: number[], failed = 0): Summary {
  const s = [...ms].sort((a, b) => a - b);
  const at = (q: number) => (s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(q * s.length))]! * 10) / 10 : 0);
  return { count: s.length, failed, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Runs `fn` over `items` with at most `limit` in flight. */
async function pool<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]!, i);
      }
    }),
  );
  return out;
}

let adminClient: AdminClient;
const admin = <T>(method: string, path: string, body?: unknown): Promise<T> => adminClient.request<T>(method, path, body);

async function enrollmentCode(): Promise<string> {
  const name = 'Load test hotel';
  const found = await admin<Paginated<Hotel>>('GET', `/hotels?search=${encodeURIComponent(name)}&pageSize=10`);
  const hotel = found.data.find((h) => h.name === name) ?? (await admin<Hotel>('POST', '/hotels', { name, code: 'LOADTEST', timezone: 'UTC' }));
  const token = await admin<{ code: string }>('POST', `/hotels/${hotel.id}/enrollment-codes`, { label: 'Load test', maxUses: Math.max(count, 1), expiresInHours: 1 });
  return token.code;
}

const STATE_FILE = join(tmpdir(), 'load-test-tvs.json');

/** TVs from the last run when they still sign in, otherwise newly enrolled ones. */
async function enrolledTvs(): Promise<DeviceRegistrationResponse[]> {
  const key = `${server} ${values.prefix}`;
  const saved = existsSync(STATE_FILE) ? (JSON.parse(readFileSync(STATE_FILE, 'utf8')) as Record<string, DeviceRegistrationResponse[]>) : {};
  const known = saved[key] ?? [];
  if (known.length >= count) {
    const probe = await timedGet('/device/config', { authorization: deviceAuthorization(known[0]!) });
    if (probe.status === 200) return known.slice(0, count);
  }
  const code = await enrollmentCode();
  console.log(`Enrolling ${count} TVs ...`);
  const regs = await pool([...Array(count).keys()], 10, (i) => registerTv(server, code, values.prefix!, i));
  writeFileSync(STATE_FILE, JSON.stringify({ ...saved, [key]: regs }), { mode: 0o600 });
  return regs;
}

interface Tv {
  reg: DeviceRegistrationResponse;
  socket: Socket;
}

async function connectTv(reg: DeviceRegistrationResponse): Promise<Tv> {
  return { reg, socket: await connectDeviceSocket(server, reg) };
}

function heartbeat(tv: Tv, i: number): Promise<number | null> {
  const started = performance.now();
  return new Promise((resolve) => {
    const payload = {
      managementMode: 'device_owner',
      metrics: { cpuPercent: 10 + (i % 40), memoryUsedMb: 900, memoryTotalMb: 2048, storageUsedMb: 3000, storageTotalMb: 8192, temperatureC: 45 + (i % 10), uptimeSeconds: 3600 + i },
    };
    tv.socket.timeout(15_000).emit('heartbeat', payload, (err: Error | null, res?: { ok: boolean }) => resolve(err || !res?.ok ? null : performance.now() - started));
  });
}

async function timedGet(path: string, headers: Record<string, string>): Promise<{ ms: number; status: number; etag: string | null; bytes: number }> {
  const started = performance.now();
  const res = await fetch(`${server}${API_PREFIX}${path}`, { headers: { 'accept-encoding': 'gzip, br', ...headers } });
  const body = await res.arrayBuffer();
  return { ms: performance.now() - started, status: res.status, etag: res.headers.get('etag'), bytes: body.byteLength };
}

async function main() {
  adminClient = await AdminClient.signIn(server, values.email!, password!);
  const regs = await enrolledTvs();

  // A web admin watching the fleet: counts what reaches it.
  const watcher = io(`${server}${SOCKET_NAMESPACES.admin}`, { transports: ['websocket'], auth: { token: adminClient.accessToken } });
  const received = { messages: 0, devices: 0, bytes: 0, events: {} as Record<string, number> };
  watcher.onAny((event: string, ...args: unknown[]) => {
    received.messages++;
    received.events[event] = (received.events[event] ?? 0) + 1;
    received.devices += event === 'deviceUpdates' && Array.isArray(args[0]) ? args[0].length : event === 'deviceUpdate' ? 1 : 0;
    received.bytes += Buffer.byteLength(JSON.stringify(args));
  });
  await new Promise<void>((resolve, reject) => {
    watcher.once('connect', () => watcher.emit('subscribe:fleet', (r: { ok: boolean; error?: string }) => (r.ok ? resolve() : reject(new Error(r.error)))));
    watcher.once('connect_error', reject);
  });

  console.log(`Connecting ${count} TV sockets ...`);
  const connectStarted = performance.now();
  const tvs = await pool(regs, 50, connectTv);
  const connectSeconds = (performance.now() - connectStarted) / 1000;
  // One heartbeat each first: TVs coming online is a one-off burst; the phase below measures the steady state.
  await Promise.all(tvs.map((tv, i) => heartbeat(tv, i)));
  await sleep(2000);
  received.messages = 0;
  received.devices = 0;
  received.bytes = 0;
  received.events = {};

  console.log(`Heartbeats for ${duration} s, every ${interval} s per TV ...`);
  const beats: number[] = [];
  let beatFailures = 0;
  const end = Date.now() + duration * 1000;
  await Promise.all(
    tvs.map(async (tv, i) => {
      await sleep(Math.random() * interval * 1000);
      while (Date.now() < end) {
        const next = Date.now() + interval * 1000;
        const ms = await heartbeat(tv, i);
        if (ms === null) beatFailures++;
        else beats.push(ms);
        await sleep(Math.max(0, next - Date.now()));
      }
    }),
  );
  await sleep(1500);
  const adminStream = { ...received, perSecond: Math.round(received.messages / duration), bytesPerSecond: Math.round(received.bytes / duration) };

  console.log('Every TV fetches its settings at once, then revalidates ...');
  const first = await Promise.all(regs.map((reg) => timedGet('/device/config', { authorization: deviceAuthorization(reg) })));
  const second = await Promise.all(
    regs.map((reg, i) => timedGet('/device/config', { authorization: deviceAuthorization(reg), ...(first[i]!.etag ? { 'if-none-match': first[i]!.etag! } : {}) })),
  );

  console.log('Web admin reads ...');
  const reads: Record<string, Summary> = {};
  for (const path of ['/devices?pageSize=100&sort=lastSeenAt&order=desc', '/devices/facets', '/dashboard/summary', '/dashboard/breakdowns', '/alerts?pageSize=50', '/audit-logs?pageSize=50']) {
    const times: number[] = [];
    let failed = 0;
    for (let n = 0; n < 20; n++) {
      const r = await timedGet(path, { authorization: `Bearer ${adminClient.accessToken}` });
      if (r.status === 200) times.push(r.ms);
      else failed++;
    }
    reads[path] = summarize(times, failed);
  }

  const ok = (rs: typeof first) => rs.filter((r) => r.status === 200 || r.status === 304);
  const result = {
    tvs: count,
    connectSeconds: Math.round(connectSeconds * 10) / 10,
    heartbeats: { ...summarize(beats, beatFailures), perSecond: Math.round(beats.length / duration) },
    adminStream,
    configHerd: { ...summarize(ok(first).map((r) => r.ms), first.length - ok(first).length), bytes: Math.round(first.reduce((a, r) => a + r.bytes, 0) / first.length), statuses: tally(first) },
    configRevalidate: { ...summarize(ok(second).map((r) => r.ms), second.length - ok(second).length), notModified: second.filter((r) => r.status === 304).length, statuses: tally(second) },
    adminReads: reads,
  };
  console.log(JSON.stringify(result, null, 2));
  if (values.out) writeFileSync(values.out, JSON.stringify(result, null, 2));

  watcher.close();
  for (const tv of tvs) tv.socket.close();

  const missed = checkLimits(result);
  if (missed === null) return;
  if (missed.length) {
    console.error(`\nStress test FAILED:\n${missed.map((m) => `  - ${m}`).join('\n')}`);
    process.exitCode = 1;
  } else console.log('\nStress test passed every limit.');
}

type Result = {
  tvs: number;
  heartbeats: Summary;
  adminStream: { perSecond: number };
  configHerd: Summary;
  configRevalidate: Summary & { notModified: number };
  adminReads: Record<string, Summary>;
};

/** The limits given on the command line that this run missed; null when none were given. */
function checkLimits(r: Result): string[] | null {
  const limit = (name: string) => (values[name as keyof typeof values] === undefined ? null : Number(values[name as keyof typeof values]));
  const checks: [boolean, string][] = [];
  if (values.check) {
    checks.push([r.heartbeats.failed === 0, `${r.heartbeats.failed} heartbeats got no answer`]);
    checks.push([r.configHerd.failed === 0, `${r.configHerd.failed} of ${r.tvs} settings fetches failed`]);
    checks.push([r.configRevalidate.notModified === r.tvs, `${r.configRevalidate.notModified} of ${r.tvs} revalidations answered 304`]);
    for (const [path, s] of Object.entries(r.adminReads)) checks.push([s.failed === 0, `${s.failed} reads of ${path} failed`]);
  }
  const heartbeat = limit('max-heartbeat-p95');
  if (heartbeat !== null) checks.push([r.heartbeats.p95 <= heartbeat, `heartbeat p95 ${r.heartbeats.p95} ms is over ${heartbeat} ms`]);
  const settings = limit('max-settings-p95');
  if (settings !== null) checks.push([r.configHerd.p95 <= settings, `settings p95 ${r.configHerd.p95} ms is over ${settings} ms`]);
  const read = limit('max-read-p95');
  if (read !== null) for (const [path, s] of Object.entries(r.adminReads)) checks.push([s.p95 <= read, `${path} p95 ${s.p95} ms is over ${read} ms`]);
  const messages = limit('max-admin-messages');
  if (messages !== null) checks.push([r.adminStream.perSecond <= messages, `${r.adminStream.perSecond} socket messages a second to the web admin, over ${messages}`]);
  return checks.length ? checks.filter(([ok]) => !ok).map(([, why]) => why) : null;
}

function tally(rs: { status: number }[]): Record<string, number> {
  const t: Record<string, number> = {};
  for (const r of rs) t[r.status] = (t[r.status] ?? 0) + 1;
  return t;
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
