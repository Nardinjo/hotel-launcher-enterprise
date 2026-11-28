import type {
  Alert,
  BreakdownItem,
  DashboardSummary,
  Device,
  EnrollmentToken,
  FleetTrendPoint,
  Hotel,
  HotelInput,
  Paginated,
  Room,
  RoomInput,
  SystemHealth,
} from '@hle/shared';
import { api } from './client';

const clean = <T extends object>(params: T) =>
  Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== '' && v !== null)) as Partial<T>;

export interface HotelListParams {
  page: number;
  pageSize: number;
  sort: 'name' | 'code' | 'city' | 'createdAt';
  order: 'asc' | 'desc';
  search?: string;
  status?: 'active' | 'inactive';
}

export interface RoomListParams {
  page: number;
  pageSize: number;
  sort: 'number' | 'floor' | 'roomType' | 'status';
  order: 'asc' | 'desc';
  search?: string;
  status?: Room['status'];
  occupied?: 'true' | 'false';
}

export interface DeviceListParams {
  page: number;
  pageSize: number;
  sort: 'name' | 'status' | 'lastSeenAt' | 'model' | 'hotel' | 'room' | 'launcherVersion';
  order: 'asc' | 'desc';
  search?: string;
  status?: Device['status'];
  hotelId?: string;
  roomId?: string;
  unassigned?: 'true';
}

export interface AlertListParams {
  page: number;
  pageSize: number;
  status?: 'open' | 'acknowledged' | 'resolved' | 'active';
  severity?: Alert['severity'];
  hotelId?: string;
  deviceId?: string;
}

export interface Breakdowns {
  brands: BreakdownItem[];
  launcherVersions: BreakdownItem[];
  androidVersions: BreakdownItem[];
}

export const hotelsApi = {
  list: (p: HotelListParams) => api.get<Paginated<Hotel>>('/hotels', { params: clean(p) }).then((r) => r.data),
  get: (id: string) => api.get<Hotel>(`/hotels/${id}`).then((r) => r.data),
  create: (b: HotelInput) => api.post<Hotel>('/hotels', b).then((r) => r.data),
  update: (id: string, b: Partial<HotelInput>) => api.patch<Hotel>(`/hotels/${id}`, b).then((r) => r.data),
  remove: (id: string) => api.delete(`/hotels/${id}`).then(() => undefined),
};

export const roomsApi = {
  list: (hotelId: string, p: RoomListParams) => api.get<Paginated<Room>>(`/hotels/${hotelId}/rooms`, { params: clean(p) }).then((r) => r.data),
  create: (hotelId: string, b: RoomInput) => api.post<Room>(`/hotels/${hotelId}/rooms`, b).then((r) => r.data),
  update: (hotelId: string, id: string, b: Partial<RoomInput>) => api.patch<Room>(`/hotels/${hotelId}/rooms/${id}`, b).then((r) => r.data),
  remove: (hotelId: string, id: string) => api.delete(`/hotels/${hotelId}/rooms/${id}`).then(() => undefined),
};

export const enrollmentApi = {
  list: (hotelId: string) => api.get<{ data: EnrollmentToken[] }>(`/hotels/${hotelId}/enrollment-codes`).then((r) => r.data.data),
  create: (hotelId: string, b: { label?: string; maxUses: number; expiresInHours: number }) =>
    api.post<EnrollmentToken>(`/hotels/${hotelId}/enrollment-codes`, b).then((r) => r.data),
  revoke: (hotelId: string, id: string) => api.delete(`/hotels/${hotelId}/enrollment-codes/${id}`).then(() => undefined),
};

export const devicesApi = {
  list: (p: DeviceListParams) => api.get<Paginated<Device>>('/devices', { params: clean(p) }).then((r) => r.data),
  get: (id: string) => api.get<Device>(`/devices/${id}`).then((r) => r.data),
  update: (id: string, b: { name?: string; roomId?: string | null }) => api.patch<Device>(`/devices/${id}`, b).then((r) => r.data),
  remove: (id: string) => api.delete(`/devices/${id}`).then(() => undefined),
};

export const alertsApi = {
  list: (p: AlertListParams) => api.get<Paginated<Alert>>('/alerts', { params: clean(p) }).then((r) => r.data),
  acknowledge: (id: string) => api.post<Alert>(`/alerts/${id}/acknowledge`).then((r) => r.data),
  resolve: (id: string) => api.post<Alert>(`/alerts/${id}/resolve`).then((r) => r.data),
};

export const dashboardApi = {
  summary: () => api.get<DashboardSummary>('/dashboard/summary').then((r) => r.data),
  trends: (hours: number) => api.get<{ data: FleetTrendPoint[] }>('/dashboard/trends', { params: { hours } }).then((r) => r.data.data),
  breakdowns: () => api.get<Breakdowns>('/dashboard/breakdowns').then((r) => r.data),
  system: () => api.get<SystemHealth>('/dashboard/system').then((r) => r.data),
};
