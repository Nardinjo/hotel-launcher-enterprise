import type { Server as HttpServer } from 'node:http';
import { Server, type Namespace, type Socket } from 'socket.io';
import { SOCKET_NAMESPACES, type AdminClientToServerEvents, type AdminServerToClientEvents } from '@hle/shared';
import { corsOrigins } from '../config/env.js';
import { logger } from '../config/logger.js';
import { eventBus } from '../realtime/event-bus.js';
import { principalService, type Principal } from '../services/principal.service.js';
import { tokenService } from '../services/token.service.js';
import { AppError } from '../utils/errors.js';

interface AdminSocketData {
  userId: string;
  sessionId: string;
  principal: Principal;
}

type AdminNamespace = Namespace<AdminClientToServerEvents, AdminServerToClientEvents, Record<string, never>, AdminSocketData>;
type AdminSocket = Socket<AdminClientToServerEvents, AdminServerToClientEvents, Record<string, never>, AdminSocketData>;

const AUDIT_ROOM = 'audit';
const userRoom = (id: string) => `user:${id}`;
const sessionRoom = (id: string) => `session:${id}`;

function setupAdminNamespace(nsp: AdminNamespace): () => void {
  nsp.use(async (socket, next) => {
    try {
      const token = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : null;
      if (!token) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
      const claims = tokenService.verifyAccessToken(token);
      const principal = await principalService.resolve(claims.sub, claims.sid);
      socket.data = { userId: principal.user.id, sessionId: principal.sessionId, principal };
      next();
    } catch (err) {
      const e = err instanceof AppError ? err : new AppError(401, 'UNAUTHORIZED', 'Authentication failed');
      const error = new Error(e.message) as Error & { data?: unknown };
      error.data = { code: e.code };
      next(error);
    }
  });

  nsp.on('connection', (socket: AdminSocket) => {
    void socket.join([userRoom(socket.data.userId), sessionRoom(socket.data.sessionId)]);

    socket.on('subscribe:audit', (ack) => {
      if (typeof ack !== 'function') return;
      if (!socket.data.principal.permissions.has('audit.read')) return ack({ ok: false, error: 'Missing permission: audit.read' });
      void socket.join(AUDIT_ROOM);
      ack({ ok: true });
    });
  });

  const offAudit = eventBus.on('audit.created', (entry) => {
    nsp.to(AUDIT_ROOM).emit('audit:created', entry);
  });

  const offRevoked = eventBus.on('session.revoked', ({ userId, familyId, reason }) => {
    const room = familyId ? sessionRoom(familyId) : userRoom(userId);
    nsp.to(room).emit('session:revoked', { reason });
    nsp.in(room).disconnectSockets(true);
  });

  const offAccess = eventBus.on('user.access_changed', ({ userId }) => {
    void (async () => {
      for (const socket of await nsp.in(userRoom(userId)).fetchSockets()) {
        try {
          const principal = await principalService.resolve(userId, socket.data.sessionId);
          socket.data.principal = principal;
          if (!principal.permissions.has('audit.read')) socket.leave(AUDIT_ROOM);
        } catch {
          socket.disconnect(true);
        }
      }
    })().catch((err: unknown) => logger.error({ err }, 'Failed to refresh socket permissions'));
  });

  return () => {
    offAudit();
    offRevoked();
    offAccess();
  };
}

export function createSocketServer(httpServer: HttpServer): { io: Server; close: () => Promise<void> } {
  const io = new Server(httpServer, {
    path: '/socket.io',
    cors: { origin: corsOrigins, credentials: true },
    serveClient: false,
    pingInterval: 25_000,
    pingTimeout: 20_000,
    maxHttpBufferSize: 1e6,
  });
  const detach = setupAdminNamespace(io.of(SOCKET_NAMESPACES.admin) as AdminNamespace);
  return {
    io,
    close: async () => {
      detach();
      await io.close();
    },
  };
}
