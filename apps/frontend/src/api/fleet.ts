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
  BulkDeviceTagsRequest,
  BulkRoomStatusRequest,
  DeviceFacets,
  DeviceHistory,
  LanStatus,
  CheckInRequest,
  ClaimPendingDeviceRequest,
  PendingDevice,
  Room,
  RoomImportResult,
  RoomInput,
  RoomStay,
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
  tag?: string;
  manufacturer?: string;
  model?: string;
  launcherVersion?: string;
  androidVersion?: string;
}

export type DeviceFilterParams = Omit<DeviceListParams, 'page' | 'pageSize' | 'sort' | 'order'>;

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
  /** `removeTvs` deletes the hotel's TVs with it; without it a hotel with TVs is refused. */
  remove: (id: string, removeTvs = false) => api.delete(`/hotels/${id}`, { params: removeTvs ? { removeTvs: 'true' } : {} }).then(() => undefined),
  uploadLogo: (id: string, file: File) => {
    const form = new FormData();
    form.append('logo', file);
    return api.post<Hotel>(`/hotels/${id}/logo`, form).then((r) => r.data);
  },
  removeLogo: (id: string) => api.delete<Hotel>(`/hotels/${id}/logo`).then((r) => r.data),
};

export const roomsApi = {
  list: (hotelId: string, p: RoomListParams) => api.get<Paginated<Room>>(`/hotels/${hotelId}/rooms`, { params: clean(p) }).then((r) => r.data),
  get: (hotelId: string, id: string) => api.get<Room>(`/hotels/${hotelId}/rooms/${id}`).then((r) => r.data),
  create: (hotelId: string, b: RoomInput) => api.post<Room>(`/hotels/${hotelId}/rooms`, b).then((r) => r.data),
  update: (hotelId: string, id: string, b: Partial<RoomInput>) => api.patch<Room>(`/hotels/${hotelId}/rooms/${id}`, b).then((r) => r.data),
  remove: (hotelId: string, id: string) => api.delete(`/hotels/${hotelId}/rooms/${id}`).then(() => undefined),
  /** A file with errors answers 422 with the same result shape, which is returned rather than thrown. */
  importCsv: (hotelId: string, file: File, options: { mode: 'upsert' | 'create'; dryRun: boolean }) => {
    const form = new FormData();
    form.append('mode', options.mode);
    form.append('dryRun', String(options.dryRun));
    form.append('file', file);
    return api
      .post<RoomImportResult>(`/hotels/${hotelId}/rooms/import`, form, { validateStatus: (s) => s === 200 || s === 422 })
      .then((r) => r.data);
  },
  checkIn: (hotelId: string, id: string, b: CheckInRequest) => api.post<Room>(`/hotels/${hotelId}/rooms/${id}/check-in`, b).then((r) => r.data),
  checkOut: (hotelId: string, id: string) => api.post<Room>(`/hotels/${hotelId}/rooms/${id}/check-out`).then((r) => r.data),
  stays: (hotelId: string, id: string, p: { page: number; pageSize: number }) =>
    api.get<Paginated<RoomStay>>(`/hotels/${hotelId}/rooms/${id}/stays`, { params: p }).then((r) => r.data),
  bulkStatus: (hotelId: string, b: BulkRoomStatusRequest) => api.post<{ updated: number }>(`/hotels/${hotelId}/rooms/bulk-status`, b).then((r) => r.data),
  exportCsv: (hotelId: string) => api.get<Blob>(`/hotels/${hotelId}/rooms/export`, { responseType: 'blob' }).then((r) => r.data),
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
  history: (id: string, hours: number) => api.get<DeviceHistory>(`/devices/${id}/history`, { params: { hours } }).then((r) => r.data),
  lan: (id: string) => api.get<LanStatus>(`/devices/${id}/lan`).then((r) => r.data),
  facets: (hotelId?: string) => api.get<DeviceFacets>('/devices/facets', { params: clean({ hotelId }) }).then((r) => r.data),
  setTags: (id: string, tags: string[]) => api.put<Device>(`/devices/${id}/tags`, { tags }).then((r) => r.data),
  bulkTags: (b: BulkDeviceTagsRequest) => api.post<{ updated: number }>('/devices/bulk-tags', b).then((r) => r.data),
  replace: (id: string, replacementId: string) => api.post<Device>(`/devices/${id}/replace`, { replacementId }).then((r) => r.data),
  exportCsv: (p: DeviceFilterParams) => api.get<Blob>('/devices/export', { params: clean(p), responseType: 'blob' }).then((r) => r.data),
};

/** TVs that announced themselves and wait to be added to a hotel. */
export const pendingDevicesApi = {
  list: () => api.get<{ data: PendingDevice[] }>('/pending-devices').then((r) => r.data.data),
  claim: (id: string, b: ClaimPendingDeviceRequest) => api.post<Device>(`/pending-devices/${id}/claim`, b).then((r) => r.data),
  dismiss: (id: string) => api.delete(`/pending-devices/${id}`).then(() => undefined),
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
