import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ChannelInput, CreateLineupRequest, M3uImportMode } from '@hle/shared';
import { iptvApi, type ChannelBulkAction } from '../api/iptv';

export const iptvKeys = {
  all: ['iptv'] as const,
  list: ['iptv', 'list'] as const,
  lineup: (id: string) => ['iptv', 'lineup', id] as const,
  channels: (id: string, search: string) => ['iptv', 'channels', id, search] as const,
  guide: (id: string, from: string, hours: number) => ['iptv', 'guide', id, from, hours] as const,
};

export const useLineups = (enabled = true) => useQuery({ queryKey: iptvKeys.list, queryFn: iptvApi.list, enabled });
export const useLineup = (id: string) => useQuery({ queryKey: iptvKeys.lineup(id), queryFn: () => iptvApi.get(id), enabled: !!id });
export const useChannels = (id: string, search = '') =>
  useQuery({ queryKey: iptvKeys.channels(id, search), queryFn: () => iptvApi.channels(id, search || undefined), placeholderData: keepPreviousData, enabled: !!id });
export const useGuide = (id: string, from: string, hours: number) => useQuery({ queryKey: iptvKeys.guide(id, from, hours), queryFn: () => iptvApi.guide(id, from, hours), enabled: !!id });

export function useIptvMutations() {
  const qc = useQueryClient();
  // Any change can alter counts, versions and the guide: refresh everything IPTV, and hotels (their lineup name).
  const done = () => {
    void qc.invalidateQueries({ queryKey: iptvKeys.all });
    void qc.invalidateQueries({ queryKey: ['hotels'] });
  };
  return {
    create: useMutation({ mutationFn: (b: CreateLineupRequest) => iptvApi.create(b), onSuccess: done }),
    update: useMutation({ mutationFn: ({ id, body }: { id: string; body: { name?: string; description?: string } }) => iptvApi.update(id, body), onSuccess: done }),
    remove: useMutation({ mutationFn: (id: string) => iptvApi.remove(id), onSuccess: done }),
    setHotels: useMutation({ mutationFn: ({ id, hotelIds }: { id: string; hotelIds: string[] }) => iptvApi.setHotels(id, hotelIds), onSuccess: done }),
    addChannel: useMutation({ mutationFn: ({ id, body }: { id: string; body: ChannelInput }) => iptvApi.addChannel(id, body), onSuccess: done }),
    updateChannel: useMutation({
      mutationFn: ({ id, channelId, body }: { id: string; channelId: string; body: Partial<ChannelInput> }) => iptvApi.updateChannel(id, channelId, body),
      onSuccess: done,
    }),
    bulk: useMutation({ mutationFn: ({ id, action, ids }: { id: string; action: ChannelBulkAction; ids: string[] }) => iptvApi.bulk(id, action, ids), onSuccess: done }),
    // A dry run changes nothing, so only a real import refreshes.
    importM3u: useMutation({
      mutationFn: ({ id, file, mode, dryRun }: { id: string; file: File; mode: M3uImportMode; dryRun: boolean }) => iptvApi.importM3u(id, file, mode, dryRun),
      onSuccess: (r) => { if (r.applied) done(); },
    }),
    importEpg: useMutation({ mutationFn: ({ id, file }: { id: string; file: File }) => iptvApi.importEpg(id, file), onSuccess: done }),
  };
}
