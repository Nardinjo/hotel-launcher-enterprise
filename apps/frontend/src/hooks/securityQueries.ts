import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { twoFactorApi } from '../api/auth';
import { securityApi } from '../api/security';

export const securityKeys = {
  overview: ['security', 'overview'] as const,
  twoFactor: ['security', 'two-factor'] as const,
};

export const useSecurityOverview = () => useQuery({ queryKey: securityKeys.overview, queryFn: securityApi.overview, refetchInterval: 60_000 });
export const useTwoFactorStatus = () => useQuery({ queryKey: securityKeys.twoFactor, queryFn: twoFactorApi.status });

/** Runs the full audit log check on demand; the overview also carries the latest result. */
export function useAuditIntegrityCheck() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: securityApi.auditIntegrity, onSuccess: () => qc.invalidateQueries({ queryKey: securityKeys.overview }) });
}
