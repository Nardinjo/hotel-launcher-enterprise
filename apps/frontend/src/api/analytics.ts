import type { AnalyticsExport, AnalyticsParams, AnalyticsReport } from '@hle/shared';
import { api } from './client';
import { dispositionName, saveBlob } from '../utils/download';

const params = ({ hotelId, from, to }: AnalyticsParams) => ({ from, to, ...(hotelId ? { hotelId } : {}) });

export const analyticsApi = {
  report: (p: AnalyticsParams) => api.get<AnalyticsReport>('/analytics', { params: params(p) }).then((r) => r.data),
  async download(p: AnalyticsParams, report: AnalyticsExport): Promise<void> {
    const res = await api.get<Blob>('/analytics/export', { params: { ...params(p), report }, responseType: 'blob', timeout: 120_000 });
    saveBlob(res.data, dispositionName(res.headers['content-disposition'], `${report}.csv`));
  },
};
