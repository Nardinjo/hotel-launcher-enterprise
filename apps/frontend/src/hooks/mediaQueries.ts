import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MediaKind, MediaScheduleInput, PlaylistInput } from '@hle/shared';
import { mediaApi } from '../api/media';

export const mediaKeys = {
  all: ['media'] as const,
  assets: (p: { kind?: MediaKind; search?: string }) => ['media', 'assets', p] as const,
  playlists: ['media', 'playlists'] as const,
  schedules: (hotelId?: string) => ['media', 'schedules', hotelId ?? 'all'] as const,
};

export const useMediaAssets = (p: { kind?: MediaKind; search?: string } = {}, enabled = true) =>
  useQuery({ queryKey: mediaKeys.assets(p), queryFn: () => mediaApi.assets(p), placeholderData: keepPreviousData, enabled });
export const usePlaylists = () => useQuery({ queryKey: mediaKeys.playlists, queryFn: mediaApi.playlists });
export const useMediaSchedules = (hotelId?: string) => useQuery({ queryKey: mediaKeys.schedules(hotelId), queryFn: () => mediaApi.schedules({ hotelId }) });

/** Every change can move counts shown elsewhere (uses, TVs reached), so the whole media cache refreshes. */
export function useMediaMutations() {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: mediaKeys.all });
  return {
    upload: useMutation({ mutationFn: ({ file, onProgress }: { file: File; onProgress?: (f: number) => void }) => mediaApi.upload(file, onProgress), onSuccess: done }),
    rename: useMutation({ mutationFn: ({ id, name }: { id: string; name: string }) => mediaApi.rename(id, name), onSuccess: done }),
    removeAsset: useMutation({ mutationFn: (id: string) => mediaApi.removeAsset(id), onSuccess: done }),
    createPlaylist: useMutation({ mutationFn: (b: PlaylistInput) => mediaApi.createPlaylist(b), onSuccess: done }),
    updatePlaylist: useMutation({ mutationFn: ({ id, body }: { id: string; body: PlaylistInput }) => mediaApi.updatePlaylist(id, body), onSuccess: done }),
    removePlaylist: useMutation({ mutationFn: (id: string) => mediaApi.removePlaylist(id), onSuccess: done }),
    createSchedule: useMutation({ mutationFn: (b: MediaScheduleInput) => mediaApi.createSchedule(b), onSuccess: done }),
    updateSchedule: useMutation({ mutationFn: ({ id, body }: { id: string; body: MediaScheduleInput }) => mediaApi.updateSchedule(id, body), onSuccess: done }),
    removeSchedule: useMutation({ mutationFn: (id: string) => mediaApi.removeSchedule(id), onSuccess: done }),
  };
}
