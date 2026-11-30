import type { AssistScreenshot, AssistSession, Paginated } from '@hle/shared';
import { api } from './client';
import { dispositionName, saveBlob } from '../utils/download';

export interface AssistListParams {
  page: number;
  pageSize: number;
  deviceId?: string;
  open?: boolean;
}

export const assistApi = {
  list: (p: AssistListParams) =>
    api.get<Paginated<AssistSession>>('/assist/sessions', { params: { ...p, open: p.open ? 'true' : undefined } }).then((r) => r.data),
  get: (id: string) => api.get<AssistSession>(`/assist/sessions/${id}`).then((r) => r.data),
  screenshot: (deviceId: string) =>
    api.post<AssistScreenshot>('/assist/screenshot', { deviceId }, { timeout: 30_000 }).then((r) => r.data),
  start: (deviceId: string) => api.post<AssistSession>('/assist/sessions', { deviceId }).then((r) => r.data),
  end: (id: string) => api.post<AssistSession>(`/assist/sessions/${id}/end`).then((r) => r.data),
  collectLogs: (id: string) => api.post<AssistSession>(`/assist/sessions/${id}/logs`, undefined, { timeout: 60_000 }).then((r) => r.data),
  async downloadLogs(id: string): Promise<void> {
    const res = await api.get<Blob>(`/assist/sessions/${id}/logs`, { responseType: 'blob' });
    saveBlob(res.data, dispositionName(res.headers['content-disposition'], 'tv-logs.txt'));
  },
};
