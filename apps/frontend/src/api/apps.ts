import type { ApkUploadResult, CreateAppRequest, DeviceApp, DeviceAppInstall, HotelAppInput, ManagedApp, UpdateAppRequest } from '@hle/shared';
import { api } from './client';

const base = '/apps';

export const appsApi = {
  list: () => api.get<ManagedApp[]>(base).then((r) => r.data),
  get: (id: string) => api.get<ManagedApp>(`${base}/${id}`).then((r) => r.data),
  create: (b: CreateAppRequest) => api.post<ManagedApp>(base, b).then((r) => r.data),
  /** APKs can be hundreds of MB: no timeout, and progress from 0 to 1. */
  upload: (file: File, notes: string, onProgress?: (fraction: number) => void) => {
    const form = new FormData();
    form.append('notes', notes);
    form.append('apk', file);
    return api
      .post<ApkUploadResult>(`${base}/upload`, form, { timeout: 0, onUploadProgress: (e) => onProgress?.(e.total ? e.loaded / e.total : 0) })
      .then((r) => r.data);
  },
  update: (id: string, b: UpdateAppRequest) => api.patch<ManagedApp>(`${base}/${id}`, b).then((r) => r.data),
  remove: (id: string) => api.delete(`${base}/${id}`).then(() => undefined),
  setIcon: (id: string, file: File) => {
    const form = new FormData();
    form.append('icon', file);
    return api.post<ManagedApp>(`${base}/${id}/icon`, form).then((r) => r.data);
  },
  removeRelease: (id: string, releaseId: string) => api.delete<ManagedApp>(`${base}/${id}/releases/${releaseId}`).then((r) => r.data),
  setHotels: (id: string, hotels: HotelAppInput[]) => api.put<ManagedApp>(`${base}/${id}/hotels`, { hotels }).then((r) => r.data),
  installs: (id: string, hotelId?: string) => api.get<DeviceAppInstall[]>(`${base}/${id}/installs`, { params: hotelId ? { hotelId } : {} }).then((r) => r.data),
  hotelApps: (hotelId: string) => api.get<DeviceApp[]>(`/hotels/${hotelId}/apps`).then((r) => r.data),
  setOrder: (hotelId: string, appIds: string[]) => api.put<DeviceApp[]>(`/hotels/${hotelId}/apps/order`, { appIds }).then((r) => r.data),
};
