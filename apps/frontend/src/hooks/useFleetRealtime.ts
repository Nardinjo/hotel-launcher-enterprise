import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Device, Paginated } from '@hle/shared';
import { useAdminSocket } from './useAdminSocket';
import { fleetKeys } from './fleetQueries';

/** A page of a device list with changed TVs swapped in; the same object when none of them is on it. */
export function patchDevicePage(page: Paginated<Device> | undefined, changed: Map<string, Device>): Paginated<Device> | undefined {
  if (!page?.data.some((row) => changed.has(row.id))) return page;
  return { ...page, data: page.data.map((row) => changed.get(row.id) ?? row) };
}

/**
 * Subscribes to live fleet events and keeps React Query caches fresh. The server sends changed TVs
 * in batches at most once a second; they are patched into the device detail and list caches in
 * place, so heartbeats cost no requests. Lists, counts and the dashboard are fetched again only
 * when a TV's status changes (online, warning, offline), at most once per second.
 */
export function useFleetRealtime(enabled = true): { connected: boolean } {
  const { socket, connected } = useAdminSocket();
  const qc = useQueryClient();
  const pending = useRef<Set<string>>(new Set());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Last status seen per TV, to tell a status change from a routine heartbeat. */
  const statuses = useRef<Map<string, Device['status']>>(new Map());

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

    const onUpdates = (devices: Device[]) => {
      const byId = new Map(devices.map((d) => [d.id, d]));
      let statusChanged = false;
      for (const d of devices) {
        const before = statuses.current.get(d.id);
        if (before !== d.status) statusChanged = true;
        statuses.current.set(d.id, d.status);
        if (qc.getQueryData(fleetKeys.device(d.id))) qc.setQueryData(fleetKeys.device(d.id), d);
      }
      qc.setQueriesData<Paginated<Device>>({ queryKey: [...fleetKeys.devices, 'list'] }, (page) => patchDevicePage(page, byId));
      if (statusChanged) schedule('devices', 'dashboard', 'hotels');
    };
    // Rooms show whether their TVs are online.
    const onStatus = () => schedule('devices', 'dashboard', 'hotels', 'rooms', 'monitoring');
    const onAlert = () => schedule('alerts', 'dashboard', 'monitoring');
    const onCommand = () => schedule('commands');

    socket.on('deviceUpdates', onUpdates);
    socket.on('deviceOnline', onStatus);
    socket.on('deviceOffline', onStatus);
    socket.on('alerts', onAlert);
    socket.on('commandUpdate', onCommand);
    return () => {
      socket.off('commandUpdate', onCommand);
      socket.off('deviceUpdates', onUpdates);
      socket.off('deviceOnline', onStatus);
      socket.off('deviceOffline', onStatus);
      socket.off('alerts', onAlert);
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
  }, [socket, connected, enabled, qc]);

  return { connected };
}
