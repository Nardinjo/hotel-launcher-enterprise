import type { CreateThemeRequest, Theme, ThemeVersion, UpdateThemeRequest } from '@hle/shared';
import { api } from './client';

export const themesApi = {
  list: () => api.get<Theme[]>('/themes').then((r) => r.data),
  get: (id: string) => api.get<Theme>(`/themes/${id}`).then((r) => r.data),
  create: (b: CreateThemeRequest) => api.post<Theme>('/themes', b).then((r) => r.data),
  update: (id: string, b: UpdateThemeRequest) => api.patch<Theme>(`/themes/${id}`, b).then((r) => r.data),
  remove: (id: string) => api.delete(`/themes/${id}`).then(() => undefined),
  uploadWallpaper: (id: string, file: File) => {
    const form = new FormData();
    form.append('wallpaper', file);
    return api.post<Theme>(`/themes/${id}/wallpapers`, form).then((r) => r.data);
  },
  publish: (id: string, note: string) => api.post<Theme>(`/themes/${id}/publish`, { note }).then((r) => r.data),
  discard: (id: string) => api.post<Theme>(`/themes/${id}/discard`).then((r) => r.data),
  versions: (id: string) => api.get<ThemeVersion[]>(`/themes/${id}/versions`).then((r) => r.data),
  restore: (id: string, version: number, note: string) => api.post<Theme>(`/themes/${id}/versions/${version}/restore`, { note }).then((r) => r.data),
  setHotels: (id: string, hotelIds: string[]) => api.put<Theme>(`/themes/${id}/hotels`, { hotelIds }).then((r) => r.data),
};
