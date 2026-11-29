/** What the simulator and the load test share: enrolling a virtual TV and calling the device API as it. */
import type { DeviceRegistrationResponse } from '@hle/shared';
import { API_PREFIX } from '@hle/shared';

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

export const deviceAuthorization = (reg: DeviceRegistrationResponse) => `Device ${reg.deviceId}:${reg.deviceSecret}`;

/** GET on the device API as this TV. */
export async function deviceGet<T>(server: string, reg: DeviceRegistrationResponse, path: string): Promise<T> {
  const res = await fetch(`${server}${API_PREFIX}${path}`, { headers: { authorization: deviceAuthorization(reg) } });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return (await res.json()) as T;
}
