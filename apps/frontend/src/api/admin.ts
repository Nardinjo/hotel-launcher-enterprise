import type { ApiKey, ApiKeyInput, BackgroundJob, Backup, CreatedApiKey, JobListParams, Paginated, PublicSettings, SettingsResponse, SystemInfo, SystemSettings } from '@hle/shared';
import { api } from './client';
import { dispositionName, saveBlob } from '../utils/download';

export const settingsApi = {
  get: () => api.get<SettingsResponse>('/settings').then((r) => r.data),
  update: (patch: Partial<SystemSettings>) => api.put<SettingsResponse>('/settings', patch).then((r) => r.data),
  publicSettings: () => api.get<PublicSettings>('/settings/public').then((r) => r.data),
};

export const systemApi = {
  info: () => api.get<SystemInfo>('/system').then((r) => r.data),
  jobs: (params: JobListParams) => api.get<Paginated<BackgroundJob>>('/system/jobs', { params }).then((r) => r.data),
  jobTypes: () => api.get<string[]>('/system/jobs/types').then((r) => r.data),
  retryJob: (id: string) => api.post<BackgroundJob>(`/system/jobs/${id}/retry`).then((r) => r.data),
};

export const apiKeysApi = {
  list: () => api.get<ApiKey[]>('/api-keys').then((r) => r.data),
  create: (b: ApiKeyInput) => api.post<CreatedApiKey>('/api-keys', b).then((r) => r.data),
  revoke: (id: string) => api.post<ApiKey>(`/api-keys/${id}/revoke`).then((r) => r.data),
};

/** Backups and restores of a large database take a while. */
const LONG = { timeout: 30 * 60_000 };

export const backupsApi = {
  list: () => api.get<Backup[]>('/backups').then((r) => r.data),
  create: (note: string) => api.post<Backup>('/backups', { note }, LONG).then((r) => r.data),
  upload: (file: File, note: string) => {
    const form = new FormData();
    form.append('note', note);
    form.append('backup', file);
    return api.post<Backup>('/backups/upload', form, LONG).then((r) => r.data);
  },
  async download(b: Backup): Promise<void> {
    const res = await api.get<Blob>(`/backups/${b.id}/download`, { responseType: 'blob', ...LONG });
    saveBlob(res.data, dispositionName(res.headers['content-disposition'], b.fileName));
  },
  remove: (id: string) => api.delete(`/backups/${id}`).then(() => undefined),
  restore: (id: string) => api.post<{ restored: Backup; safety: Backup }>(`/backups/${id}/restore`, undefined, LONG).then((r) => r.data),
};
