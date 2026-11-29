import type { MediaAsset, MediaKind, MediaSchedule, MediaScheduleInput, Playlist, PlaylistInput } from '@hle/shared';
import { api } from './client';

export const mediaApi = {
  assets: (p: { kind?: MediaKind; search?: string } = {}) => api.get<MediaAsset[]>('/media/assets', { params: p }).then((r) => r.data),
  upload: (file: File, onProgress?: (fraction: number) => void) => {
    const form = new FormData();
    form.append('file', file);
    return api.post<MediaAsset>('/media/assets', form, { timeout: 0, onUploadProgress: (e) => onProgress?.(e.total ? e.loaded / e.total : 0) }).then((r) => r.data);
  },
  rename: (id: string, name: string) => api.patch<MediaAsset>(`/media/assets/${id}`, { name }).then((r) => r.data),
  removeAsset: (id: string) => api.delete(`/media/assets/${id}`).then(() => undefined),
  playlists: () => api.get<Playlist[]>('/media/playlists').then((r) => r.data),
  createPlaylist: (b: PlaylistInput) => api.post<Playlist>('/media/playlists', b).then((r) => r.data),
  updatePlaylist: (id: string, b: PlaylistInput) => api.put<Playlist>(`/media/playlists/${id}`, b).then((r) => r.data),
  removePlaylist: (id: string) => api.delete(`/media/playlists/${id}`).then(() => undefined),
  schedules: (p: { hotelId?: string } = {}) => api.get<MediaSchedule[]>('/media/schedules', { params: p }).then((r) => r.data),
  createSchedule: (b: MediaScheduleInput) => api.post<MediaSchedule>('/media/schedules', b).then((r) => r.data),
  updateSchedule: (id: string, b: MediaScheduleInput) => api.put<MediaSchedule>(`/media/schedules/${id}`, b).then((r) => r.data),
  removeSchedule: (id: string) => api.delete(`/media/schedules/${id}`).then(() => undefined),
};
