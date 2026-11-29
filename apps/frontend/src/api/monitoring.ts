import type {
  AlertRuleSet,
  MaintenanceWindow,
  MaintenanceWindowInput,
  MonitoringOverview,
  MonitoringRules,
  NotificationChannel,
  NotificationChannelInput,
  NotificationDelivery,
  NotificationSettings,
} from '@hle/shared';
import { api } from './client';

export const monitoringApi = {
  overview: (days: number, hotelId?: string) => api.get<MonitoringOverview>('/monitoring/overview', { params: { days, ...(hotelId ? { hotelId } : {}) } }).then((r) => r.data),
  rules: () => api.get<MonitoringRules>('/monitoring/rules').then((r) => r.data),
  setDefaults: (rules: AlertRuleSet) => api.put<MonitoringRules>('/monitoring/rules/defaults', rules).then((r) => r.data),
  setHotelRules: (hotelId: string, overrides: Partial<AlertRuleSet>) => api.put<MonitoringRules>(`/monitoring/rules/hotels/${hotelId}`, overrides).then((r) => r.data),
  maintenance: () => api.get<MaintenanceWindow[]>('/monitoring/maintenance').then((r) => r.data),
  createMaintenance: (b: MaintenanceWindowInput) => api.post<MaintenanceWindow>('/monitoring/maintenance', b).then((r) => r.data),
  endMaintenance: (id: string) => api.delete(`/monitoring/maintenance/${id}`).then(() => undefined),
  notificationSettings: () => api.get<NotificationSettings>('/monitoring/notifications/settings').then((r) => r.data),
  channels: () => api.get<NotificationChannel[]>('/monitoring/notifications/channels').then((r) => r.data),
  createChannel: (b: NotificationChannelInput) => api.post<NotificationChannel>('/monitoring/notifications/channels', b).then((r) => r.data),
  updateChannel: (id: string, b: NotificationChannelInput) => api.put<NotificationChannel>(`/monitoring/notifications/channels/${id}`, b).then((r) => r.data),
  removeChannel: (id: string) => api.delete(`/monitoring/notifications/channels/${id}`).then(() => undefined),
  testChannel: (id: string) => api.post<NotificationDelivery>(`/monitoring/notifications/channels/${id}/test`).then((r) => r.data),
  rotateSecret: (id: string) => api.post<NotificationChannel>(`/monitoring/notifications/channels/${id}/rotate-secret`).then((r) => r.data),
  deliveries: (channelId?: string) => api.get<NotificationDelivery[]>('/monitoring/notifications/deliveries', { params: channelId ? { channelId } : {} }).then((r) => r.data),
};
