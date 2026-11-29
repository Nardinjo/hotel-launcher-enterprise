import type { AuditLogEntry, Paginated } from '@hle/shared';
import { dispositionName, saveBlob } from '../utils/download';
import { api } from './client';

export interface AuditFilter {
  search?: string;
  action?: string;
  outcome?: 'success' | 'failure';
  actorId?: string;
  entityType?: string;
  entityId?: string;
  from?: string;
  to?: string;
}

export interface AuditListParams extends AuditFilter {
  page: number;
  pageSize: number;
  sort: 'occurredAt' | 'action' | 'actorEmail' | 'outcome';
  order: 'asc' | 'desc';
}

function clean<T extends object>(params: T): Partial<T> {
  return Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== '')) as Partial<T>;
}

export const auditApi = {
  list: (params: AuditListParams) => api.get<Paginated<AuditLogEntry>>('/audit-logs', { params: clean(params) }).then((r) => r.data),
  actions: () => api.get<{ data: string[] }>('/audit-logs/actions').then((r) => r.data.data),
  /** Downloads the export through the authenticated client and saves it as a file. */
  async download(filter: AuditFilter, format: 'csv' | 'json'): Promise<void> {
    const res = await api.get<Blob>('/audit-logs/export', { params: clean({ ...filter, format }), responseType: 'blob', timeout: 300_000 });
    saveBlob(res.data, dispositionName(res.headers['content-disposition'], `audit-log.${format}`));
  },
};
