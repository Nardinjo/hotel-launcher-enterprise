import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Device } from '@hle/shared';
import { useAdminSocket } from './useAdminSocket';
import { fleetKeys } from './fleetQueries';

/**
 * Subscribes to live fleet events and keeps React Query caches fresh. Device updates patch the
 * device detail cache directly; list and dashboard queries are refreshed at most once per second
 * so a burst of heartbeats from a large fleet doesn't flood the API.
 */
export function useFleetRealtime(enabled = true): { connected: boolean } {
  const { socket, connected } = useAdminSocket();
  const qc = useQueryClient();
  const pending = useRef<Set<string>>(new Set());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!enabled || !connected) return;
    void socket.emitWithAck('subscribe:fleet').catch(() => undefined);

    const flush = () => {
      timer.current = null;
      for (const key of pending.current) void qc.invalidateQueries({ queryKey: [key] });
      pending.current.clear();
    };
    const schedule = (...keys: string[]) => {
      keys.forEach((k) => pending.current.add(k));
      timer.current ??= setTimeout(flush, 1000);
    };

    const onUpdate = (device: Device) => {
      qc.setQueryData(fleetKeys.device(device.id), device);
      schedule('devices', 'dashboard', 'hotels');
    };
    // Rooms show whether their TVs are online.
    const onStatus = () => schedule('devices', 'dashboard', 'hotels', 'rooms', 'monitoring');
    const onAlert = () => schedule('alerts', 'dashboard', 'monitoring');
    const onCommand = () => schedule('commands');

    socket.on('deviceUpdate', onUpdate);
    socket.on('deviceOnline', onStatus);
    socket.on('deviceOffline', onStatus);
    socket.on('alerts', onAlert);
    socket.on('commandUpdate', onCommand);
    return () => {
      socket.off('commandUpdate', onCommand);
      socket.off('deviceUpdate', onUpdate);
      socket.off('deviceOnline', onStatus);
      socket.off('deviceOffline', onStatus);
      socket.off('alerts', onAlert);
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
  }, [socket, connected, enabled, qc]);

  return { connected };
}
