/**
 * Test data made through the real API, shared by the web admin's UI tests and the browser
 * end-to-end tests: hotels with enrolled TVs, users with a role, and TVs connected like the launcher.
 */
import type { CommandMessage, CommandResultMessage, DeviceRegistrationResponse } from '@hle/shared';
import type { Socket } from 'socket.io-client';
import type { AdminClient } from './admin-client.js';
import { connectDeviceSocket, registerTv, sendHeartbeat } from './tv-client.js';

/** Unique per call, so tests running side by side never collide. */
export const unique = (prefix: string) => `${prefix} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const uniqueCode = (letter: string) => `${letter}${Date.now().toString(36).slice(-6)}${Math.random().toString(36).slice(2, 4)}`.toUpperCase();

/** A new hotel with `count` TVs enrolled through the launcher's registration API. */
export async function hotelWithTvs(admin: AdminClient, count: number, name = unique('Test Hotel'), timezone = 'Europe/Rome') {
  const { hotel, code } = await admin.hotelWithCode({ name, code: uniqueCode('T'), timezone }, count);
  const prefix = unique('tv').replace(' ', '-');
  const tvs: DeviceRegistrationResponse[] = [];
  for (let i = 0; i < count; i++) tvs.push(await registerTv(admin.server, code, prefix, i));
  return { hotel, tvs };
}

/** A new user with a system role (by name) and a known password. */
export async function newUser(admin: AdminClient, roleName: string, extra: Record<string, unknown> = {}) {
  const roles = await admin.request<{ id: string; name: string }[] | { data: { id: string; name: string }[] }>('GET', '/roles');
  const role = (Array.isArray(roles) ? roles : roles.data).find((r) => r.name === roleName);
  if (!role) throw new Error(`No role named ${roleName}`);
  const who = { email: `${unique('user').replace(' ', '.')}@hotel.test`, password: 'User-Password-2026!' };
  await admin.request('POST', '/users', { fullName: unique('Test User'), email: who.email, password: who.password, roleIds: [role.id], allHotels: true, hotelIds: [], mustChangePassword: false, ...extra });
  return who;
}

export interface ConnectedTv {
  socket: Socket;
  /** Commands the TV received, in order. */
  received: CommandMessage[];
  close: () => void;
}

/**
 * Connects an enrolled TV over the device socket, as the launcher does, and sends one heartbeat so
 * it shows as online. Commands are answered with `answer` (succeeded by default).
 */
export async function connectTv(server: string, tv: DeviceRegistrationResponse, answer: (cmd: CommandMessage) => CommandResultMessage = () => ({ status: 'succeeded' })): Promise<ConnectedTv> {
  const received: CommandMessage[] = [];
  const socket = await connectDeviceSocket(server, tv, {
    setup: (s) =>
      s.on('command', (cmd: CommandMessage, ack: (r: CommandResultMessage) => void) => {
        received.push(cmd);
        ack(answer(cmd));
      }),
  });
  await sendHeartbeat(socket, { cpuPercent: 12, memoryUsedMb: 900, memoryTotalMb: 2048, storageUsedMb: 4000, storageTotalMb: 8000, temperatureC: 45, uptimeSeconds: 600 });
  return { socket, received, close: () => socket.disconnect() };
}
