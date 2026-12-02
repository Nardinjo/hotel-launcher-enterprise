import type { LauncherBuild, OtaCampaign, OtaCampaignAction, OtaCampaignInput, OtaDeviceProgress, OtaDeviceState } from '@hle/shared';
import { api } from './client';
import { postApk } from './apps';

export const otaApi = {
  builds: () => api.get<LauncherBuild[]>('/ota/builds').then((r) => r.data),
  uploadBuild: (file: File, notes: string, onProgress?: (fraction: number) => void) => postApk<LauncherBuild>('/ota/builds/upload', file, notes, onProgress),
  removeBuild: (id: string) => api.delete(`/ota/builds/${id}`).then(() => undefined),
  campaigns: () => api.get<OtaCampaign[]>('/ota/campaigns').then((r) => r.data),
  campaign: (id: string) => api.get<OtaCampaign>(`/ota/campaigns/${id}`).then((r) => r.data),
  create: (b: OtaCampaignInput) => api.post<OtaCampaign>('/ota/campaigns', b).then((r) => r.data),
  update: (id: string, b: OtaCampaignInput) => api.put<OtaCampaign>(`/ota/campaigns/${id}`, b).then((r) => r.data),
  act: (id: string, action: OtaCampaignAction) => api.post<OtaCampaign>(`/ota/campaigns/${id}/actions`, { action }).then((r) => r.data),
  remove: (id: string) => api.delete(`/ota/campaigns/${id}`).then(() => undefined),
  installOnDevice: (deviceId: string, buildId: string) => api.post<OtaCampaign>(`/ota/devices/${deviceId}/install`, { buildId }).then((r) => r.data),
  devices: (id: string, state?: OtaDeviceState) => api.get<OtaDeviceProgress[]>(`/ota/campaigns/${id}/devices`, { params: state ? { state } : {} }).then((r) => r.data),
};
