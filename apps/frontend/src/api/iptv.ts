import type { Channel, ChannelInput, ChannelLineup, CreateLineupRequest, EpgImportResult, Guide, M3uImportMode, M3uImportResult } from '@hle/shared';
import { dispositionName, saveBlob } from '../utils/download';
import { api } from './client';

const base = '/iptv/lineups';
const fileForm = (field: string, file: File, fields: Record<string, string> = {}) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append(field, file);
  return form;
};

export type ChannelBulkAction = 'enable' | 'disable' | 'delete';

export const iptvApi = {
  list: () => api.get<ChannelLineup[]>(base).then((r) => r.data),
  get: (id: string) => api.get<ChannelLineup>(`${base}/${id}`).then((r) => r.data),
  create: (b: CreateLineupRequest) => api.post<ChannelLineup>(base, b).then((r) => r.data),
  update: (id: string, b: { name?: string; description?: string }) => api.patch<ChannelLineup>(`${base}/${id}`, b).then((r) => r.data),
  remove: (id: string) => api.delete(`${base}/${id}`).then(() => undefined),
  setHotels: (id: string, hotelIds: string[]) => api.put<ChannelLineup>(`${base}/${id}/hotels`, { hotelIds }).then((r) => r.data),
  channels: (id: string, search?: string) => api.get<Channel[]>(`${base}/${id}/channels`, { params: search ? { search } : {} }).then((r) => r.data),
  addChannel: (id: string, b: ChannelInput) => api.post<Channel>(`${base}/${id}/channels`, b).then((r) => r.data),
  updateChannel: (id: string, channelId: string, b: Partial<ChannelInput>) => api.patch<Channel>(`${base}/${id}/channels/${channelId}`, b).then((r) => r.data),
  bulk: (id: string, action: ChannelBulkAction, ids: string[]) => api.post<{ affected: number }>(`${base}/${id}/channels/bulk`, { action, ids }).then((r) => r.data),
  importM3u: (id: string, file: File, mode: M3uImportMode, dryRun: boolean) =>
    api.post<M3uImportResult>(`${base}/${id}/import/m3u`, fileForm('playlist', file, { mode, dryRun: String(dryRun) })).then((r) => r.data),
  importEpg: (id: string, file: File) => api.post<EpgImportResult>(`${base}/${id}/import/epg`, fileForm('guide', file), { timeout: 300_000 }).then((r) => r.data),
  guide: (id: string, from: string, hours: number) => api.get<Guide>(`${base}/${id}/guide`, { params: { from, hours } }).then((r) => r.data),
  async exportM3u(id: string): Promise<void> {
    const res = await api.get<Blob>(`${base}/${id}/export.m3u`, { responseType: 'blob' });
    saveBlob(res.data, dispositionName(res.headers['content-disposition'], 'channels.m3u'));
  },
};
