/** The part of a TV's socket the gateway needs. */
export interface GatewaySocket {
  readonly connected: boolean;
  emit(event: string, ...args: unknown[]): unknown;
  timeout(ms: number): { emitWithAck(event: string, ...args: unknown[]): Promise<unknown> };
}

export class DeviceUnreachableError extends Error {}

/**
 * TVs connected to this API process, for messages that need an answer straight away (remote
 * commands, remote assistance). Running several API processes needs the Socket.IO Redis adapter.
 */
class DeviceGateway {
  private readonly sockets = new Map<string, GatewaySocket>();

  register(deviceId: string, socket: GatewaySocket): void {
    this.sockets.set(deviceId, socket);
  }

  unregister(deviceId: string, socket: GatewaySocket): void {
    if (this.sockets.get(deviceId) === socket) this.sockets.delete(deviceId);
  }

  socket(deviceId: string): GatewaySocket | null {
    const s = this.sockets.get(deviceId);
    return s?.connected ? s : null;
  }

  isConnected(deviceId: string): boolean {
    return this.socket(deviceId) !== null;
  }

  emit(deviceId: string, event: string, payload: unknown): boolean {
    const s = this.socket(deviceId);
    s?.emit(event, payload);
    return !!s;
  }

  /** Sends and waits for the TV's acknowledgement. Throws DeviceUnreachableError when it does not answer. */
  async request<T>(deviceId: string, event: string, payload: unknown, timeoutMs: number): Promise<T> {
    const s = this.socket(deviceId);
    if (!s) throw new DeviceUnreachableError('The TV is not connected');
    try {
      return (await s.timeout(timeoutMs).emitWithAck(event, payload)) as T;
    } catch {
      throw new DeviceUnreachableError('The TV did not answer');
    }
  }
}

export const deviceGateway = new DeviceGateway();
