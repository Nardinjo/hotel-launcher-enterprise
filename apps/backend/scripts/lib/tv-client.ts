/** What the simulator, the load test and the test suites share: enrolling a virtual TV and acting as it. */
import { io, type Socket } from 'socket.io-client';
import { API_PREFIX, SOCKET_NAMESPACES, type DeviceMetrics, type DeviceRegistrationResponse, type ManagementMode, type PairingAnnounceResponse, type PairingStatus } from '@hle/shared';

const MODELS = [
  ['Philips', '50HFL5114U'],
  ['Samsung', 'HG55BU800'],
  ['LG', '55UR762H'],
  ['Xiaomi', 'MiBox S'],
  ['TCL', '43P745'],
] as const;
const VERSIONS = ['1.0.0', '1.0.0', '1.0.0', '0.9.4'];
const ANDROID = [['12', 31], ['11', 30], ['13', 33], ['9', 28]] as const;

/** Enrolls TV number `i` through the real registration API. The same prefix and index re-enroll the same TV. */
export async function registerTv(server: string, code: string, prefix: string, i: number): Promise<DeviceRegistrationResponse> {
  const [manufacturer, model] = MODELS[i % MODELS.length]!;
  const [androidVersion, sdkInt] = ANDROID[i % ANDROID.length]!;
  const res = await fetch(`${server}${API_PREFIX}/devices/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      enrollmentCode: code,
      hardwareId: `${prefix}-${String(i + 1).padStart(4, '0')}`,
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

/** A new TV announcing itself without a code, as the launcher does on first start; it then waits to be added. */
/** `ipAddress` is the TV's own network address, as the launcher reports it. */
export async function announceTv(server: string, hardwareId: string, i = 0, ipAddress?: string): Promise<PairingAnnounceResponse> {
  const [manufacturer, model] = MODELS[i % MODELS.length]!;
  const [androidVersion, sdkInt] = ANDROID[i % ANDROID.length]!;
  const res = await fetch(`${server}${API_PREFIX}/device/pairing`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ hardwareId, serial: `SN${(200000 + i).toString(36).toUpperCase()}`, manufacturer, model, androidVersion, sdkInt, launcherVersion: VERSIONS[i % VERSIONS.length]!, ...(ipAddress ? { ipAddress } : {}) }),
  });
  const body = (await res.json()) as PairingAnnounceResponse & { error?: { message: string } };
  if (!res.ok) throw new Error(`Announce ${hardwareId}: ${res.status} ${body.error?.message ?? ''}`);
  return body;
}

/** What a waiting TV learns when it polls. Once claimed, its credentials are `{ deviceId, deviceSecret: pendingSecret }`. */
export async function pollPairing(server: string, pending: PairingAnnounceResponse): Promise<PairingStatus> {
  const res = await fetch(`${server}${API_PREFIX}/device/pairing`, { headers: { authorization: `Pending ${pending.pendingId}:${pending.pendingSecret}` } });
  if (!res.ok) throw new Error(`Pairing status: ${res.status}`);
  return (await res.json()) as PairingStatus;
}

export const deviceAuthorization = (reg: DeviceRegistrationResponse) => `Device ${reg.deviceId}:${reg.deviceSecret}`;

/** GET on the device API as this TV. */
export async function deviceGet<T>(server: string, reg: DeviceRegistrationResponse, path: string): Promise<T> {
  const res = await fetch(`${server}${API_PREFIX}${path}`, { headers: { authorization: deviceAuthorization(reg) } });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return (await res.json()) as T;
}

/**
 * Opens the TV's device socket and waits until the server has registered it. `setup` adds listeners
 * before connecting, so commands queued for the TV are not missed.
 */
export function connectDeviceSocket(server: string, reg: DeviceRegistrationResponse, { timeoutMs = 20_000, setup }: { timeoutMs?: number; setup?: (socket: Socket) => void } = {}): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = io(`${server}${SOCKET_NAMESPACES.device}`, { transports: ['websocket'], auth: { deviceId: reg.deviceId, secret: reg.deviceSecret }, reconnection: false, forceNew: true, autoConnect: false });
    setup?.(socket);
    socket.connect();
    const timer = setTimeout(() => {
      socket.disconnect();
      reject(new Error(`TV socket did not register in ${timeoutMs / 1000} s`));
    }, timeoutMs);
    socket.once('registered', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

/** Sends one heartbeat and resolves with the server's answer. */
export function sendHeartbeat(socket: Socket, metrics: DeviceMetrics = {}, managementMode: ManagementMode = 'device_owner'): Promise<{ ok: boolean }> {
  return new Promise((resolve) => socket.emit('heartbeat', { managementMode, metrics }, (ack: { ok: boolean }) => resolve(ack)));
}
