import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BulkDeviceTagsRequest, BulkRoomStatusRequest, CheckInRequest, ClaimPendingDeviceRequest, HotelInput, RoomInput } from '@hle/shared';
import {
  alertsApi,
  dashboardApi,
  devicesApi,
  enrollmentApi,
  hotelsApi,
  pendingDevicesApi,
  roomsApi,
  type AlertListParams,
  type DeviceListParams,
  type HotelListParams,
  type RoomListParams,
} from '../api/fleet';

export const fleetKeys = {
  hotels: ['hotels'] as const,
  hotelList: (p: HotelListParams) => ['hotels', 'list', p] as const,
  hotel: (id: string) => ['hotels', 'detail', id] as const,
  rooms: (hotelId: string) => ['rooms', hotelId] as const,
  roomList: (hotelId: string, p: RoomListParams) => ['rooms', hotelId, p] as const,
  room: (hotelId: string, roomId: string) => ['rooms', hotelId, 'detail', roomId] as const,
  roomStays: (hotelId: string, roomId: string, page: number) => ['rooms', hotelId, 'stays', roomId, page] as const,
  enrollment: (hotelId: string) => ['enrollment', hotelId] as const,
  devices: ['devices'] as const,
  deviceList: (p: DeviceListParams) => ['devices', 'list', p] as const,
  device: (id: string) => ['devices', 'detail', id] as const,
  // Kept outside the 'devices' prefix: live heartbeats refresh device lists every second, history needn't.
  deviceHistory: (id: string, hours: number) => ['deviceHistory', id, hours] as const,
  deviceFacets: (hotelId: string | undefined) => ['deviceFacets', hotelId ?? 'all'] as const,
  pendingDevices: ['pendingDevices'] as const,
  alerts: ['alerts'] as const,
  alertList: (p: AlertListParams) => ['alerts', 'list', p] as const,
  dashboard: ['dashboard'] as const,
};

export const useHotelList = (p: HotelListParams, enabled = true) =>
  useQuery({ queryKey: fleetKeys.hotelList(p), queryFn: () => hotelsApi.list(p), placeholderData: keepPreviousData, enabled });
/** All hotels the user can see, for pickers. */
export const useHotelOptions = (enabled = true) =>
  useHotelList({ page: 1, pageSize: 200, sort: 'name', order: 'asc' }, enabled);
export const useHotel = (id: string, enabled = true) => useQuery({ queryKey: fleetKeys.hotel(id), queryFn: () => hotelsApi.get(id), enabled: enabled && !!id });
export const useRoomList = (hotelId: string, p: RoomListParams, enabled = true) =>
  useQuery({ queryKey: fleetKeys.roomList(hotelId, p), queryFn: () => roomsApi.list(hotelId, p), placeholderData: keepPreviousData, enabled: enabled && !!hotelId });
export const useEnrollmentCodes = (hotelId: string) => useQuery({ queryKey: fleetKeys.enrollment(hotelId), queryFn: () => enrollmentApi.list(hotelId) });
export const useDeviceList = (p: DeviceListParams, enabled = true) =>
  useQuery({ queryKey: fleetKeys.deviceList(p), queryFn: () => devicesApi.list(p), placeholderData: keepPreviousData, enabled });
export const useDevice = (id: string | null) => useQuery({ queryKey: fleetKeys.device(id ?? ''), queryFn: () => devicesApi.get(id!), enabled: !!id });
export const useDeviceHistory = (id: string | null, hours: number) =>
  useQuery({ queryKey: fleetKeys.deviceHistory(id ?? '', hours), queryFn: () => devicesApi.history(id!, hours), enabled: !!id, placeholderData: keepPreviousData, refetchInterval: 60_000 });
/** What the TV last found on its network and is setting up there; polled while shown. */
export const useDeviceLan = (id: string | null) =>
  useQuery({ queryKey: ['devices', 'lan', id ?? ''], queryFn: () => devicesApi.lan(id!), enabled: !!id, refetchInterval: 3_000 });
export const useDeviceFacets = (hotelId?: string) =>
  useQuery({ queryKey: fleetKeys.deviceFacets(hotelId), queryFn: () => devicesApi.facets(hotelId), staleTime: 60_000 });
export const useAlertList = (p: AlertListParams, enabled = true) =>
  useQuery({ queryKey: fleetKeys.alertList(p), queryFn: () => alertsApi.list(p), placeholderData: keepPreviousData, enabled });

export const useDashboardSummary = () => useQuery({ queryKey: [...fleetKeys.dashboard, 'summary'], queryFn: dashboardApi.summary, refetchInterval: 60_000 });
export const useFleetTrends = (hours: number) =>
  useQuery({ queryKey: [...fleetKeys.dashboard, 'trends', hours], queryFn: () => dashboardApi.trends(hours), refetchInterval: 5 * 60_000 });
export const useBreakdowns = () => useQuery({ queryKey: [...fleetKeys.dashboard, 'breakdowns'], queryFn: dashboardApi.breakdowns });
export const useSystemHealth = (enabled: boolean) =>
  useQuery({ queryKey: [...fleetKeys.dashboard, 'system'], queryFn: dashboardApi.system, refetchInterval: 30_000, enabled });

function useInvalidate() {
  const qc = useQueryClient();
  return (...keys: readonly (readonly unknown[])[]) => Promise.all(keys.map((queryKey) => qc.invalidateQueries({ queryKey })));
}

export function useHotelMutations() {
  const invalidate = useInvalidate();
  const done = () => invalidate(fleetKeys.hotels, fleetKeys.dashboard);
  return {
    create: useMutation({ mutationFn: (b: HotelInput) => hotelsApi.create(b), onSuccess: done }),
    update: useMutation({ mutationFn: ({ id, body }: { id: string; body: Partial<HotelInput> }) => hotelsApi.update(id, body), onSuccess: done }),
    remove: useMutation({ mutationFn: ({ id, removeTvs }: { id: string; removeTvs?: boolean }) => hotelsApi.remove(id, removeTvs), onSuccess: () => invalidate(fleetKeys.hotels, fleetKeys.dashboard, fleetKeys.devices) }),
    uploadLogo: useMutation({ mutationFn: ({ id, file }: { id: string; file: File }) => hotelsApi.uploadLogo(id, file), onSuccess: done }),
    removeLogo: useMutation({ mutationFn: (id: string) => hotelsApi.removeLogo(id), onSuccess: done }),
  };
}

export const useRoom = (hotelId: string, roomId: string | null) =>
  useQuery({ queryKey: fleetKeys.room(hotelId, roomId ?? ''), queryFn: () => roomsApi.get(hotelId, roomId!), enabled: !!roomId });

export const useRoomStays = (hotelId: string, roomId: string | null, page: number, pageSize = 10) =>
  useQuery({
    queryKey: fleetKeys.roomStays(hotelId, roomId ?? '', page),
    queryFn: () => roomsApi.stays(hotelId, roomId!, { page, pageSize }),
    placeholderData: keepPreviousData,
    enabled: !!roomId,
  });

export function useRoomMutations(hotelId: string) {
  const invalidate = useInvalidate();
  const done = () => invalidate(fleetKeys.rooms(hotelId), fleetKeys.hotels, fleetKeys.dashboard);
  return {
    create: useMutation({ mutationFn: (b: RoomInput) => roomsApi.create(hotelId, b), onSuccess: done }),
    update: useMutation({ mutationFn: ({ id, body }: { id: string; body: Partial<RoomInput> }) => roomsApi.update(hotelId, id, body), onSuccess: done }),
    remove: useMutation({ mutationFn: (id: string) => roomsApi.remove(hotelId, id), onSuccess: done }),
    checkIn: useMutation({ mutationFn: ({ id, body }: { id: string; body: CheckInRequest }) => roomsApi.checkIn(hotelId, id, body), onSuccess: done }),
    checkOut: useMutation({ mutationFn: (id: string) => roomsApi.checkOut(hotelId, id), onSuccess: done }),
    bulkStatus: useMutation({ mutationFn: (b: BulkRoomStatusRequest) => roomsApi.bulkStatus(hotelId, b), onSuccess: done }),
    importCsv: useMutation({
      mutationFn: ({ file, mode, dryRun }: { file: File; mode: 'upsert' | 'create'; dryRun: boolean }) => roomsApi.importCsv(hotelId, file, { mode, dryRun }),
      onSuccess: (r) => (r.applied ? done() : undefined),
    }),
  };
}

export function useEnrollmentMutations(hotelId: string) {
  const invalidate = useInvalidate();
  const done = () => invalidate(fleetKeys.enrollment(hotelId));
  return {
    create: useMutation({ mutationFn: (b: { label?: string; maxUses: number; expiresInHours: number }) => enrollmentApi.create(hotelId, b), onSuccess: done }),
    revoke: useMutation({ mutationFn: (id: string) => enrollmentApi.revoke(hotelId, id), onSuccess: done }),
  };
}

export function useDeviceMutations() {
  const invalidate = useInvalidate();
  const done = () => invalidate(fleetKeys.devices, ['rooms'], fleetKeys.hotels, fleetKeys.dashboard);
  return {
    update: useMutation({ mutationFn: ({ id, body }: { id: string; body: { name?: string; roomId?: string | null } }) => devicesApi.update(id, body), onSuccess: done }),
    remove: useMutation({ mutationFn: (id: string) => devicesApi.remove(id), onSuccess: done }),
    setTags: useMutation({ mutationFn: ({ id, tags }: { id: string; tags: string[] }) => devicesApi.setTags(id, tags), onSuccess: () => invalidate(fleetKeys.devices, ['deviceFacets']) }),
    bulkTags: useMutation({ mutationFn: (b: BulkDeviceTagsRequest) => devicesApi.bulkTags(b), onSuccess: () => invalidate(fleetKeys.devices, ['deviceFacets']) }),
    replace: useMutation({
      mutationFn: ({ id, replacementId }: { id: string; replacementId: string }) => devicesApi.replace(id, replacementId),
      onSuccess: () => { done(); invalidate(['deviceFacets'], ['deviceHistory']); },
    }),
  };
}

/** New TVs waiting to be added; refreshed every few seconds so a TV that was just switched on shows up. */
export const usePendingDevices = (enabled = true) =>
  useQuery({ queryKey: fleetKeys.pendingDevices, queryFn: pendingDevicesApi.list, refetchInterval: 5_000, enabled });

export function usePendingDeviceMutations() {
  const invalidate = useInvalidate();
  return {
    claim: useMutation({
      mutationFn: ({ id, body }: { id: string; body: ClaimPendingDeviceRequest }) => pendingDevicesApi.claim(id, body),
      onSuccess: () => invalidate(fleetKeys.pendingDevices, fleetKeys.devices, ['rooms'], fleetKeys.hotels, fleetKeys.dashboard, ['deviceFacets']),
    }),
    dismiss: useMutation({ mutationFn: (id: string) => pendingDevicesApi.dismiss(id), onSuccess: () => invalidate(fleetKeys.pendingDevices) }),
  };
}

export function useAlertMutations() {
  const invalidate = useInvalidate();
  const done = () => invalidate(fleetKeys.alerts, fleetKeys.dashboard);
  return {
    acknowledge: useMutation({ mutationFn: (id: string) => alertsApi.acknowledge(id), onSuccess: done }),
    resolve: useMutation({ mutationFn: (id: string) => alertsApi.resolve(id), onSuccess: done }),
  };
}
