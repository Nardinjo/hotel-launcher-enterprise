import type { AuditIntegrity, SecurityOverview } from '@hle/shared';
import { api } from './client';

export const securityApi = {
  overview: () => api.get<SecurityOverview>('/security').then((r) => r.data),
  auditIntegrity: () => api.get<AuditIntegrity>('/audit-logs/integrity', { timeout: 5 * 60_000 }).then((r) => r.data),
};
