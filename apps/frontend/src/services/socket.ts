import { io, type Socket } from 'socket.io-client';
import { SOCKET_NAMESPACES, type AdminClientToServerEvents, type AdminServerToClientEvents } from '@hle/shared';
import { sessionStore } from './session';

export type AdminSocket = Socket<AdminServerToClientEvents, AdminClientToServerEvents>;

let socket: AdminSocket | null = null;

/**
 * One shared admin socket per tab. It authenticates with the current access token on each
 * (re)connect, refreshing the token first if the server rejects it as expired.
 */
export function getAdminSocket(): AdminSocket {
  if (socket) return socket;
  const s: AdminSocket = io(SOCKET_NAMESPACES.admin, {
    path: '/socket.io',
    transports: ['websocket', 'polling'],
    autoConnect: false,
    auth: (cb) => cb({ token: sessionStore.accessToken }),
  });
  s.on('connect_error', async (err: Error & { data?: { code?: string } }) => {
    if (err.data?.code === 'TOKEN_EXPIRED') {
      const session = await sessionStore.refresh();
      if (session) s.connect();
    }
  });
  s.on('session:revoked', () => sessionStore.set(null, false));
  socket = s;
  sessionStore.subscribe((session) => {
    if (!session) s.disconnect();
  });
  return s;
}
