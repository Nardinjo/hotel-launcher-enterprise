import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { OtaCampaignAction, OtaCampaignInput, OtaDeviceState } from '@hle/shared';
import { otaApi } from '../api/ota';

export const otaKeys = {
  all: ['ota'] as const,
  builds: ['ota', 'builds'] as const,
  campaigns: ['ota', 'campaigns'] as const,
  campaign: (id: string) => ['ota', 'campaign', id] as const,
  devices: (id: string, state: string) => ['ota', 'devices', id, state] as const,
};

// TVs report progress as they go, so running campaigns refresh while they are open.
const LIVE_MS = 10_000;

export const useBuilds = () => useQuery({ queryKey: otaKeys.builds, queryFn: otaApi.builds });
export const useCampaigns = () => useQuery({ queryKey: otaKeys.campaigns, queryFn: otaApi.campaigns, refetchInterval: LIVE_MS });
export const useCampaign = (id: string) => useQuery({ queryKey: otaKeys.campaign(id), queryFn: () => otaApi.campaign(id), enabled: !!id, refetchInterval: LIVE_MS });
export const useCampaignDevices = (id: string, state?: OtaDeviceState) =>
  useQuery({ queryKey: otaKeys.devices(id, state ?? ''), queryFn: () => otaApi.devices(id, state), enabled: !!id, refetchInterval: LIVE_MS });

export function useOtaMutations() {
  const qc = useQueryClient();
  const done = () => void qc.invalidateQueries({ queryKey: otaKeys.all });
  return {
    uploadBuild: useMutation({
      mutationFn: ({ file, notes, onProgress }: { file: File; notes: string; onProgress?: (f: number) => void }) => otaApi.uploadBuild(file, notes, onProgress),
      onSuccess: done,
    }),
    removeBuild: useMutation({ mutationFn: (id: string) => otaApi.removeBuild(id), onSuccess: done }),
    create: useMutation({ mutationFn: (b: OtaCampaignInput) => otaApi.create(b), onSuccess: done }),
    update: useMutation({ mutationFn: ({ id, body }: { id: string; body: OtaCampaignInput }) => otaApi.update(id, body), onSuccess: done }),
    act: useMutation({ mutationFn: ({ id, action }: { id: string; action: OtaCampaignAction }) => otaApi.act(id, action), onSuccess: done }),
    remove: useMutation({ mutationFn: (id: string) => otaApi.remove(id), onSuccess: done }),
    installOnDevice: useMutation({ mutationFn: ({ deviceId, buildId }: { deviceId: string; buildId: string }) => otaApi.installOnDevice(deviceId, buildId), onSuccess: done }),
  };
}
