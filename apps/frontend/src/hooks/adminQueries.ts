import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DEFAULT_SETTINGS, passwordPolicyErrors, passwordPolicyText, type ApiKeyInput, type JobListParams, type SystemSettings } from '@hle/shared';
import { apiKeysApi, backupsApi, settingsApi, systemApi } from '../api/admin';

export const adminKeys = {
  settings: ['admin', 'settings'] as const,
  publicSettings: ['admin', 'public-settings'] as const,
  system: ['admin', 'system'] as const,
  apiKeys: ['admin', 'api-keys'] as const,
  backups: ['admin', 'backups'] as const,
  jobs: ['admin', 'jobs'] as const,
  jobList: (p: JobListParams) => ['admin', 'jobs', 'list', p] as const,
};

export const useSettings = () => useQuery({ queryKey: adminKeys.settings, queryFn: settingsApi.get });
export const usePublicSettings = () => useQuery({ queryKey: adminKeys.publicSettings, queryFn: settingsApi.publicSettings, staleTime: 60_000 });
export const useSystemInfo = () => useQuery({ queryKey: adminKeys.system, queryFn: systemApi.info, refetchInterval: 30_000 });
export const useApiKeys = () => useQuery({ queryKey: adminKeys.apiKeys, queryFn: apiKeysApi.list });
export const useBackups = () => useQuery({ queryKey: adminKeys.backups, queryFn: backupsApi.list });
export const useBackgroundJobs = (p: JobListParams) => useQuery({ queryKey: adminKeys.jobList(p), queryFn: () => systemApi.jobs(p), placeholderData: keepPreviousData, refetchInterval: 15_000 });
export const useJobTypes = () => useQuery({ queryKey: [...adminKeys.jobs, 'types'], queryFn: systemApi.jobTypes, staleTime: 60_000 });

export function useRetryJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => systemApi.retryJob(id),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: adminKeys.jobs }), qc.invalidateQueries({ queryKey: adminKeys.system })]),
  });
}

/** The platform's name; the built-in one until the settings have loaded. */
export function usePlatformName(): string {
  return usePublicSettings().data?.platformName ?? DEFAULT_SETTINGS.platformName;
}

/** Password rules with the minimum length set in System settings. */
export function usePasswordRule() {
  const minLength = usePublicSettings().data?.passwordMinLength ?? DEFAULT_SETTINGS.passwordMinLength;
  return { minLength, text: passwordPolicyText(minLength), errors: (password: string) => passwordPolicyErrors(password, minLength) };
}

export function useSettingsMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<SystemSettings>) => settingsApi.update(patch),
    onSuccess: (data) => {
      qc.setQueryData(adminKeys.settings, data);
      void qc.invalidateQueries({ queryKey: adminKeys.publicSettings });
      void qc.invalidateQueries({ queryKey: adminKeys.system });
    },
  });
}

export function useApiKeyMutations() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: adminKeys.apiKeys });
  return {
    create: useMutation({ mutationFn: (b: ApiKeyInput) => apiKeysApi.create(b), onSuccess: refresh }),
    revoke: useMutation({ mutationFn: (id: string) => apiKeysApi.revoke(id), onSuccess: refresh }),
  };
}

export function useBackupMutations() {
  const qc = useQueryClient();
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: adminKeys.backups }), qc.invalidateQueries({ queryKey: adminKeys.system })]);
  return {
    create: useMutation({ mutationFn: (note: string) => backupsApi.create(note), onSuccess: refresh }),
    upload: useMutation({ mutationFn: ({ file, note }: { file: File; note: string }) => backupsApi.upload(file, note), onSuccess: refresh }),
    remove: useMutation({ mutationFn: (id: string) => backupsApi.remove(id), onSuccess: refresh }),
    // Everything may have changed: drop every cached query.
    restore: useMutation({ mutationFn: (id: string) => backupsApi.restore(id), onSuccess: () => qc.invalidateQueries() }),
  };
}
