import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AlertRuleSet, MaintenanceWindowInput, NotificationChannelInput } from '@hle/shared';
import { monitoringApi } from '../api/monitoring';

export const monitoringKeys = {
  all: ['monitoring'] as const,
  overview: (days: number, hotelId: string) => ['monitoring', 'overview', days, hotelId] as const,
  rules: ['monitoring', 'rules'] as const,
  maintenance: ['monitoring', 'maintenance'] as const,
  settings: ['monitoring', 'settings'] as const,
  channels: ['monitoring', 'channels'] as const,
  deliveries: (channelId: string) => ['monitoring', 'deliveries', channelId] as const,
};

/** The overview follows the fleet, so it refreshes while open (alerts also arrive live). */
const LIVE_MS = 30_000;

export const useMonitoringOverview = (days: number, hotelId = '') =>
  useQuery({ queryKey: monitoringKeys.overview(days, hotelId), queryFn: () => monitoringApi.overview(days, hotelId || undefined), refetchInterval: LIVE_MS });
export const useAlertRules = () => useQuery({ queryKey: monitoringKeys.rules, queryFn: monitoringApi.rules });
export const useMaintenanceWindows = () => useQuery({ queryKey: monitoringKeys.maintenance, queryFn: monitoringApi.maintenance, refetchInterval: LIVE_MS });
export const useNotificationSettings = () => useQuery({ queryKey: monitoringKeys.settings, queryFn: monitoringApi.notificationSettings, staleTime: Infinity });
export const useChannels = () => useQuery({ queryKey: monitoringKeys.channels, queryFn: monitoringApi.channels });
export const useDeliveries = (channelId = '') =>
  useQuery({ queryKey: monitoringKeys.deliveries(channelId), queryFn: () => monitoringApi.deliveries(channelId || undefined), refetchInterval: LIVE_MS });

export function useMonitoringMutations() {
  const qc = useQueryClient();
  const done = () => void qc.invalidateQueries({ queryKey: monitoringKeys.all });
  return {
    setDefaults: useMutation({ mutationFn: (rules: AlertRuleSet) => monitoringApi.setDefaults(rules), onSuccess: done }),
    setHotelRules: useMutation({ mutationFn: ({ hotelId, overrides }: { hotelId: string; overrides: Partial<AlertRuleSet> }) => monitoringApi.setHotelRules(hotelId, overrides), onSuccess: done }),
    createMaintenance: useMutation({ mutationFn: (b: MaintenanceWindowInput) => monitoringApi.createMaintenance(b), onSuccess: done }),
    endMaintenance: useMutation({ mutationFn: (id: string) => monitoringApi.endMaintenance(id), onSuccess: done }),
    createChannel: useMutation({ mutationFn: (b: NotificationChannelInput) => monitoringApi.createChannel(b), onSuccess: done }),
    updateChannel: useMutation({ mutationFn: ({ id, body }: { id: string; body: NotificationChannelInput }) => monitoringApi.updateChannel(id, body), onSuccess: done }),
    removeChannel: useMutation({ mutationFn: (id: string) => monitoringApi.removeChannel(id), onSuccess: done }),
    testChannel: useMutation({ mutationFn: (id: string) => monitoringApi.testChannel(id), onSuccess: done }),
    rotateSecret: useMutation({ mutationFn: (id: string) => monitoringApi.rotateSecret(id), onSuccess: done }),
  };
}
