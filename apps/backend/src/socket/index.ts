import type { Server as HttpServer } from 'node:http';
import { Server, type Namespace, type Socket } from 'socket.io';
import {
  ASSIST_KEYS,
  COMMAND_ACK_TIMEOUT_SECONDS,
  DEVICE_HEARTBEAT_INTERVAL_SECONDS,
  SOCKET_NAMESPACES,
  type AdminClientToServerEvents,
  type AdminServerToClientEvents,
  type DeviceClientToServerEvents,
  type DeviceServerToClientEvents,
} from '@hle/shared';
import { z } from 'zod';
import { realtimeStats } from '../realtime/stats.js';
import { assistService } from '../services/assist.service.js';
import { CommandConnectionLost, commandService, type CommandSender } from '../services/command.service.js';
import { deviceGateway } from '../realtime/device-gateway.js';
import { deviceService } from '../services/device.service.js';
import { corsOrigins, httpsEnforced } from '../config/env.js';
import { isSecureRequest } from '../middleware/transport.js';
import { logger } from '../config/logger.js';
import { eventBus } from '../realtime/event-bus.js';
import { principalService, type Principal } from '../services/principal.service.js';
import { tokenService } from '../services/token.service.js';
import { AppError } from '../utils/errors.js';
import { assertAccountReady } from '../middleware/auth.js';

interface AdminSocketData {
  userId: string;
  sessionId: string;
  principal: Principal;
}

type AdminNamespace = Namespace<AdminClientToServerEvents, AdminServerToClientEvents, Record<string, never>, AdminSocketData>;
type AdminSocket = Socket<AdminClientToServerEvents, AdminServerToClientEvents, Record<string, never>, AdminSocketData>;

const AUDIT_ROOM = 'audit';
const FLEET_ALL_ROOM = 'fleet:all';
const fleetHotelRoom = (id: string) => `fleet:hotel:${id}`;
const deviceRoom = (id: string) => `device:${id}`;
const deviceHotelRoom = (id: string) => `hotel:${id}`;
const userRoom = (id: string) => `user:${id}`;
const sessionRoom = (id: string) => `session:${id}`;
const assistRoom = (id: string) => `assist:${id}`;

const assistJoinSchema = z.object({ sessionId: z.uuid() });
const assistKeySchema = z.object({ sessionId: z.uuid(), key: z.enum(ASSIST_KEYS) });

function setupAdminNamespace(nsp: AdminNamespace): () => void {
  nsp.use(async (socket, next) => {
    try {
      const token = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : null;
      if (!token) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
      const claims = tokenService.verifyAccessToken(token);
      const principal = await principalService.resolve(claims.sub, claims.sid);
      await assertAccountReady(principal.user, false);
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
    realtimeStats.adminClients++;
    socket.on('disconnect', () => {
      realtimeStats.adminClients--;
    });
    void socket.join([userRoom(socket.data.userId), sessionRoom(socket.data.sessionId)]);

    socket.on('subscribe:fleet', (ack) => {
      if (typeof ack !== 'function') return;
      const { permissions, hotelScope } = socket.data.principal;
      if (!permissions.has('dashboard.read') && !permissions.has('devices.read')) return ack({ ok: false, error: 'Missing permission: devices.read' });
      void socket.join(hotelScope.all ? [FLEET_ALL_ROOM] : [...hotelScope.hotelIds].map(fleetHotelRoom));
      ack({ ok: true });
    });

    socket.on('assist:join', (payload, ack) => {
      if (typeof ack !== 'function') return;
      const parsed = assistJoinSchema.safeParse(payload);
      if (!parsed.success) return ack({ ok: false, error: 'Invalid session' });
      const { permissions, hotelScope } = socket.data.principal;
      if (!permissions.has('remote.assist')) return ack({ ok: false, error: 'Missing permission: remote.assist' });
      assistService
        .get(hotelScope, parsed.data.sessionId)
        .then((session) => {
          void socket.join(assistRoom(session.id));
          ack({ ok: true });
          socket.emit('assist:session', session);
        })
        .catch(() => ack({ ok: false, error: 'Assistance session not found' }));
    });

    socket.on('assist:leave', (payload) => {
      const parsed = assistJoinSchema.safeParse(payload);
      if (parsed.success) void socket.leave(assistRoom(parsed.data.sessionId));
    });

    socket.on('assist:key', (payload, ack) => {
      if (typeof ack !== 'function') return;
      const parsed = assistKeySchema.safeParse(payload);
      if (!parsed.success) return ack({ ok: false, error: 'Invalid key' });
      const { permissions, hotelScope } = socket.data.principal;
      if (!permissions.has('remote.assist')) return ack({ ok: false, error: 'Missing permission: remote.assist' });
      assistService
        .key(hotelScope, parsed.data.sessionId, parsed.data.key)
        .then(ack)
        .catch(() => ack({ ok: false, error: 'Assistance session not found' }));
    });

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

  /** Fleet events go to all-hotel subscribers and to subscribers of the device's hotel. */
  const fleetTargets = (hotelId: string | null) => (hotelId ? nsp.to(FLEET_ALL_ROOM).to(fleetHotelRoom(hotelId)) : nsp.to(FLEET_ALL_ROOM));
  const offFleet = [
    eventBus.on('device.online', (p) => fleetTargets(p.hotelId).emit('deviceOnline', p)),
    eventBus.on('device.offline', (p) => fleetTargets(p.hotelId).emit('deviceOffline', p)),
    eventBus.on('devices.updated', (devices) => {
      // Everyone who sees all hotels gets the whole batch; hotel-scoped users only their hotels' TVs.
      nsp.to(FLEET_ALL_ROOM).emit('deviceUpdates', devices);
      const byHotel = new Map<string, typeof devices>();
      for (const d of devices) {
        if (!d.hotelId) continue;
        const list = byHotel.get(d.hotelId);
        if (list) list.push(d);
        else byHotel.set(d.hotelId, [d]);
      }
      for (const [hotelId, list] of byHotel) nsp.to(fleetHotelRoom(hotelId)).emit('deviceUpdates', list);
    }),
    eventBus.on('alert.changed', (a) => fleetTargets(a.hotelId).emit('alerts', a)),
    eventBus.on('command.updated', (c) => fleetTargets(c.hotelId).emit('commandUpdate', c)),
    eventBus.on('assist.session', (a) => nsp.to(assistRoom(a.id)).emit('assist:session', a)),
    eventBus.on('assist.frame', (f) => nsp.to(assistRoom(f.sessionId)).emit('assist:frame', f)),
  ];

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
          if (!principal.permissions.has('remote.assist')) for (const room of socket.rooms) if (room.startsWith('assist:')) socket.leave(room);
          // Hotel scope may have changed: drop fleet rooms; the client re-subscribes on reconnect.
          for (const room of socket.rooms) if (room.startsWith('fleet:')) socket.leave(room);
          if (principal.permissions.has('dashboard.read') || principal.permissions.has('devices.read')) {
            socket.join(principal.hotelScope.all ? [FLEET_ALL_ROOM] : [...principal.hotelScope.hotelIds].map(fleetHotelRoom));
          }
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
    offFleet.forEach((off) => off());
  };
}

interface DeviceSocketData {
  deviceId: string;
}

type DeviceNamespace = Namespace<DeviceClientToServerEvents, DeviceServerToClientEvents, Record<string, never>, DeviceSocketData>;
type DeviceSocket = Socket<DeviceClientToServerEvents, DeviceServerToClientEvents, Record<string, never>, DeviceSocketData>;

const commandSender =
  (socket: DeviceSocket): CommandSender =>
  (message) =>
    socket
      .timeout(COMMAND_ACK_TIMEOUT_SECONDS * 1000)
      .emitWithAck('command', message)
      .catch((err: unknown) => {
        // A TV whose connection died mid-command (standby, a new address) gets safe commands again later.
        throw socket.connected ? err : new CommandConnectionLost('The TV lost its connection');
      });

/** Retries a TV's registration briefly: a closed connection is never reopened by older launchers. */
async function loadDevice(socket: DeviceSocket, deviceId: string) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await deviceService.get({ all: true }, deviceId);
    } catch (err) {
      if (attempt >= REGISTER_ATTEMPTS || !socket.connected) throw err;
      logger.warn({ err, deviceId, attempt }, 'Loading a connecting TV failed; retrying');
      await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
    }
  }
}
const REGISTER_ATTEMPTS = 3;

const assistConsentSchema = z.object({ sessionId: z.uuid(), granted: z.boolean() });
const assistReach = z.enum(['full', 'launcher', 'none']);
const assistStateSchema = z.object({ sessionId: z.uuid(), screen: assistReach, keys: assistReach, foregroundApp: z.string().max(255).nullable() });
const assistFrameSchema = z.object({ sessionId: z.uuid(), image: z.instanceof(Buffer), width: z.number().int().min(1).max(8192), height: z.number().int().min(1).max(8192) });
const assistEndedSchema = z.object({ sessionId: z.uuid() });

const heartbeatSchema = z.object({
  launcherVersion: z.string().max(32).optional(),
  launcherVersionCode: z.number().int().min(0).max(2_147_483_647).optional(),
  managementMode: z.enum(['device_owner', 'device_admin', 'standard']).optional(),
  ipAddress: z.string().max(64).optional(),
  metrics: z
    .object({
      cpuPercent: z.number().min(0).max(100).optional(),
      memoryUsedMb: z.number().min(0).optional(),
      memoryTotalMb: z.number().min(0).optional(),
      storageUsedMb: z.number().min(0).optional(),
      storageTotalMb: z.number().min(0).optional(),
      temperatureC: z.number().min(-50).max(200).optional(),
      uptimeSeconds: z.number().min(0).optional(),
      wifiRssi: z.number().min(-150).max(0).optional(),
      networkType: z.enum(['ethernet', 'wifi', 'other']).optional(),
      foregroundApp: z.string().max(255).optional(),
    })
    .strip(),
});

/** TVs authenticate with the id and secret issued at enrolment and report heartbeats. */
function setupDeviceNamespace(nsp: DeviceNamespace): () => void {
  nsp.use(async (socket, next) => {
    const { deviceId, secret } = (socket.handshake.auth ?? {}) as { deviceId?: unknown; secret?: unknown };
    let device: Awaited<ReturnType<typeof deviceService.authenticate>> = null;
    try {
      device = typeof deviceId === 'string' && typeof secret === 'string' ? await deviceService.authenticate(deviceId, secret) : null;
    } catch (err) {
      // A server fault must not look like a revoked TV, or TVs would drop their credentials.
      logger.error({ err }, 'Device authentication error');
      const error = new Error('Server error, try again') as Error & { data?: unknown };
      error.data = { code: 'SERVER_ERROR' };
      return next(error);
    }
    if (!device) {
      const error = new Error('Device authentication failed') as Error & { data?: unknown };
      error.data = { code: 'DEVICE_UNAUTHORIZED' };
      return next(error);
    }
    socket.data = { deviceId: device.id };
    next();
  });

  nsp.on('connection', (socket) => {
    const { deviceId } = socket.data;
    realtimeStats.deviceConnected(deviceId);
    void socket.join(deviceRoom(deviceId));
    const ip = socket.handshake.address ?? null;

    void loadDevice(socket, deviceId)
      .then((d) => {
        if (!socket.connected) return;
        if (d.hotelId) void socket.join(deviceHotelRoom(d.hotelId));
        socket.emit('registered', { deviceId, hotelId: d.hotelId, roomId: d.roomId, heartbeatIntervalSeconds: DEVICE_HEARTBEAT_INTERVAL_SECONDS });
        deviceGateway.register(deviceId, socket);
        void commandService.deliverPending(deviceId, commandSender(socket));
      })
      .catch((err: unknown) => {
        logger.error({ err, deviceId }, 'Could not register a connecting TV');
        socket.disconnect(true);
      });

    socket.on('heartbeat', (payload, ack) => {
      const parsed = heartbeatSchema.safeParse(payload);
      if (!parsed.success) {
        ack?.({ ok: false, error: 'Invalid heartbeat payload' });
        return;
      }
      deviceService
        .heartbeat(deviceId, parsed.data, ip)
        .then((status) => ack?.({ ok: true, status }))
        .catch((err: unknown) => {
          logger.warn({ err, deviceId }, 'Heartbeat failed');
          ack?.({ ok: false, error: 'Heartbeat failed' });
        });
    });

    const onAssist = <T>(schema: z.ZodType<T>, handle: (p: T) => Promise<void> | void) => (payload: unknown) => {
      const parsed = schema.safeParse(payload);
      if (!parsed.success) return;
      Promise.resolve(handle(parsed.data)).catch((err: unknown) => logger.warn({ err, deviceId }, 'Remote assistance message failed'));
    };
    socket.on('assistConsent', onAssist(assistConsentSchema, (p) => assistService.consent(deviceId, p.sessionId, p.granted)));
    socket.on('assistState', onAssist(assistStateSchema, (p) => assistService.state(deviceId, p)));
    socket.on('assistFrame', onAssist(assistFrameSchema, (p) => void assistService.frame(deviceId, p.sessionId, p.image, p.width, p.height)));
    socket.on('assistEnded', onAssist(assistEndedSchema, (p) => assistService.endedOnTv(deviceId, p.sessionId)));

    socket.on('disconnect', () => {
      deviceGateway.unregister(deviceId, socket);
      if (realtimeStats.deviceDisconnected(deviceId) === 0) {
        deviceService.markOffline(deviceId).catch((err: unknown) => logger.error({ err, deviceId }, 'Failed to mark device offline'));
        assistService.deviceDisconnected(deviceId).catch((err: unknown) => logger.error({ err, deviceId }, 'Failed to end remote assistance'));
      }
    });
  });

  const offRevoked = eventBus.on('device.revoked', ({ deviceId }) => {
    nsp.in(deviceRoom(deviceId)).disconnectSockets(true);
  });
  const offConfig = eventBus.on('device.config_changed', ({ hotelId, deviceId }) => {
    if (hotelId) nsp.to(deviceHotelRoom(hotelId)).emit('configChanged');
    if (deviceId) nsp.to(deviceRoom(deviceId)).emit('configChanged');
    // Neither: everything may have changed (a restore), so every TV reloads.
    if (!hotelId && !deviceId) nsp.emit('configChanged');
  });
  const offDispatch = eventBus.on('command.dispatch', ({ deviceIds }) => {
    for (const id of deviceIds) {
      const socket = deviceGateway.socket(id) as DeviceSocket | null;
      if (socket) void commandService.deliverPending(id, commandSender(socket));
    }
  });
  return () => {
    offRevoked();
    offConfig();
    offDispatch();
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
    // Batched fleet updates are repetitive JSON and shrink several times; small messages go as they are.
    perMessageDeflate: { threshold: 1024 },
    // TVs and the web admin alike: no realtime connection over plain HTTP when HTTPS is enforced.
    allowRequest: (req, callback) => callback(null, !httpsEnforced() || isSecureRequest(req)),
  });
  const detachAdmin = setupAdminNamespace(io.of(SOCKET_NAMESPACES.admin) as AdminNamespace);
  const detachDevice = setupDeviceNamespace(io.of(SOCKET_NAMESPACES.device) as DeviceNamespace);
  return {
    io,
    close: async () => {
      detachAdmin();
      detachDevice();
      await io.close();
    },
  };
}
