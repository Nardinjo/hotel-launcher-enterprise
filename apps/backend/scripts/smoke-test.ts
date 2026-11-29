/**
 * Checks a running deployment end to end, through its public address: HTTPS and the redirect to it,
 * security headers, the web admin, the API, a TV enrolling and connecting over a secure socket, and
 * Prometheus metrics. Used by CI against the Docker Compose stack, and after deploying a server.
 *
 *   HLE_ADMIN_PASSWORD=... HLE_METRICS_TOKEN=... npm run smoke-test -w @hle/backend -- \
 *     --server https://tv.yourhotel.com --email admin@yourhotel.com [--expect-version 1.4.0] [--cleanup]
 *
 * It creates a "Smoke test" hotel with one TV; --cleanup deletes them again at the end.
 * For a self-signed certificate (Caddy's local one), pass its CA with NODE_EXTRA_CA_CERTS.
 */
import { parseArgs } from 'node:util';
import { API_PREFIX } from '@hle/shared';
import { AdminClient } from './lib/admin-client.js';
import { hotelWithTvs, unique } from './lib/fixtures.js';
import { connectDeviceSocket, deviceGet, sendHeartbeat } from './lib/tv-client.js';

const { values } = parseArgs({
  options: {
    server: { type: 'string' },
    email: { type: 'string' },
    'http-url': { type: 'string' },
    'expect-version': { type: 'string' },
    cleanup: { type: 'boolean', default: false },
  },
});
const server = values.server?.replace(/\/$/, '');
const password = process.env.HLE_ADMIN_PASSWORD;
if (!server?.startsWith('https://') || !values.email || !password) {
  console.error('Usage: HLE_ADMIN_PASSWORD=... [HLE_METRICS_TOKEN=...] smoke-test --server https://host --email admin@host [--http-url http://host] [--expect-version x.y.z] [--cleanup]');
  process.exit(2);
}
const httpUrl = values['http-url'] ?? server.replace(/^https:/, 'http:');

let failed = 0;
async function check(name: string, fn: () => Promise<string | void>): Promise<void> {
  const started = Date.now();
  try {
    const detail = await fn();
    console.log(`ok    ${name}${detail ? ` (${detail})` : ''} ${Date.now() - started} ms`);
  } catch (err) {
    failed++;
    console.log(`FAIL  ${name}: ${err instanceof Error ? err.message : String(err)}`);
  }
}
function expect(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(message);
}

await check('API health over HTTPS', async () => {
  const res = await fetch(`${server}${API_PREFIX}/health/ready`);
  expect(res.ok, `status ${res.status}`);
  const health = (await (await fetch(`${server}${API_PREFIX}/health`)).json()) as { version: string; revision: string | null };
  if (values['expect-version']) expect(health.version === values['expect-version'], `version ${health.version}, expected ${values['expect-version']}`);
  return `version ${health.version}${health.revision ? `, ${health.revision}` : ''}`;
});

await check('plain HTTP is sent to HTTPS', async () => {
  const res = await fetch(`${httpUrl}/fleet/hotels`, { redirect: 'manual' });
  expect(res.status === 308 || res.status === 301, `status ${res.status}`);
  const location = res.headers.get('location') ?? '';
  expect(location.startsWith('https://') && location.endsWith('/fleet/hotels'), `location ${location}`);
});

await check('web admin page, with its security headers', async () => {
  const res = await fetch(`${server}/`);
  expect(res.ok, `status ${res.status}`);
  const html = await res.text();
  expect(html.includes('<div id="root">'), 'no app root in the page');
  expect(/<meta http-equiv="Content-Security-Policy" content="default-src (&#39;|')self\1; script-src \1self\1;/.test(html), 'no content security policy in the page');
  expect(res.headers.get('content-security-policy') === "frame-ancestors 'none'", `CSP header ${res.headers.get('content-security-policy')}`);
  expect(res.headers.get('strict-transport-security')?.startsWith('max-age=31536000'), 'no HSTS');
  expect(res.headers.get('x-content-type-options') === 'nosniff', 'no nosniff');
  expect(res.headers.get('cache-control') === 'no-cache', `page cache-control ${res.headers.get('cache-control')}`);
  const script = /src="(\/assets\/[^"]+\.js)"/.exec(html)?.[1];
  expect(script, 'no script in the page');
  const asset = await fetch(`${server}${script}`);
  expect(asset.ok && asset.headers.get('cache-control')?.includes('immutable'), `script ${asset.status} ${asset.headers.get('cache-control')}`);
  expect((await fetch(`${server}${script}.map`)).headers.get('content-type')?.startsWith('text/html'), 'source maps are served');
});

await check('a deep link loads the web admin', async () => {
  const res = await fetch(`${server}/fleet/hotels`);
  expect(res.ok && (await res.text()).includes('<div id="root">'), `status ${res.status}`);
});

await check('API errors stay JSON (not the web admin page)', async () => {
  const res = await fetch(`${server}${API_PREFIX}/no-such-route`);
  expect(res.status === 401 && res.headers.get('content-type')?.includes('application/json'), `status ${res.status} ${res.headers.get('content-type')}`);
  const media = await fetch(`${server}/media/no-such-file.png`);
  expect(media.status === 404, `media status ${media.status}`);
});

let admin: AdminClient | null = null;
await check('administrator signs in', async () => {
  admin = await AdminClient.signIn(server, values.email!, password);
});

let hotelId: string | null = null;
if (admin) {
  const a: AdminClient = admin;
  await check('a TV enrolls, connects over a secure socket and shows as online', async () => {
    const { hotel, tvs } = await hotelWithTvs(a, 1, unique('Smoke test'), 'UTC');
    hotelId = hotel.id;
    const tv = tvs[0]!;
    const socket = await connectDeviceSocket(server, tv);
    try {
      expect((await sendHeartbeat(socket, { cpuPercent: 5, uptimeSeconds: 60 })).ok, 'heartbeat refused');
      const config = await deviceGet<{ hotel: { name: string } }>(server, tv, '/device/config');
      expect(config.hotel.name === hotel.name, 'TV got another hotel');
      const device = await a.request<{ status: string; transport?: string }>('GET', `/devices/${tv.deviceId}`);
      expect(device.status === 'online', `status ${device.status}`);
    } finally {
      socket.disconnect();
    }
  });
}

await check('Prometheus metrics', async () => {
  const token = process.env.HLE_METRICS_TOKEN;
  if (!token) return 'skipped: HLE_METRICS_TOKEN not set';
  const res = await fetch(`${server}${API_PREFIX}/metrics`, { headers: { authorization: `Bearer ${token}` } });
  expect(res.ok, `status ${res.status}`);
  const text = await res.text();
  expect(/^hle_database_up 1$/m.test(text), 'database not up in metrics');
  expect(/^hle_tvs\{status="online"\} \d+$/m.test(text), 'no TV counts');
  expect((await fetch(`${server}${API_PREFIX}/metrics`)).status === 401, 'metrics open without the token');
});

if (values.cleanup && admin && hotelId) {
  const a: AdminClient = admin;
  await check('clean up the smoke test hotel', async () => {
    const devices = await a.request<{ data: { id: string }[] }>('GET', `/devices?hotelId=${hotelId}`);
    for (const d of devices.data) await a.request('DELETE', `/devices/${d.id}`);
    await a.request('DELETE', `/hotels/${hotelId}`);
  });
}

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exitCode = failed ? 1 : 0;
