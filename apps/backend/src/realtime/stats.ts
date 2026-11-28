/** Live connection counters maintained by the socket layer and read by the health endpoint. */
class RealtimeStats {
  adminClients = 0;
  private readonly deviceSockets = new Map<string, number>();

  deviceConnected(deviceId: string): number {
    const n = (this.deviceSockets.get(deviceId) ?? 0) + 1;
    this.deviceSockets.set(deviceId, n);
    return n;
  }

  /** Returns how many sockets the device still has open. */
  deviceDisconnected(deviceId: string): number {
    const n = Math.max(0, (this.deviceSockets.get(deviceId) ?? 1) - 1);
    if (n === 0) this.deviceSockets.delete(deviceId);
    else this.deviceSockets.set(deviceId, n);
    return n;
  }

  snapshot() {
    return { adminClients: this.adminClients, deviceClients: this.deviceSockets.size };
  }
}

export const realtimeStats = new RealtimeStats();
