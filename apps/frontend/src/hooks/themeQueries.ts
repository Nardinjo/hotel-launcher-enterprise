import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateThemeRequest, Theme, UpdateThemeRequest } from '@hle/shared';
import { themesApi } from '../api/themes';

export const themeKeys = {
  all: ['themes'] as const,
  list: ['themes', 'list'] as const,
  theme: (id: string) => ['themes', 'detail', id] as const,
  versions: (id: string) => ['themes', 'versions', id] as const,
};

export const useThemes = () => useQuery({ queryKey: themeKeys.list, queryFn: themesApi.list });
export const useTheme = (id: string, enabled = true) => useQuery({ queryKey: themeKeys.theme(id), queryFn: () => themesApi.get(id), enabled: enabled && !!id });
export const useThemeVersions = (id: string) => useQuery({ queryKey: themeKeys.versions(id), queryFn: () => themesApi.versions(id) });

export function useThemeMutations() {
  const qc = useQueryClient();
  // The server answers with the updated theme: show it at once, then refresh lists, versions and hotels.
  const done = (t?: Theme) => {
    if (t) qc.setQueryData(themeKeys.theme(t.id), t);
    void qc.invalidateQueries({ queryKey: themeKeys.all });
    void qc.invalidateQueries({ queryKey: ['hotels'] });
  };
  return {
    create: useMutation({ mutationFn: (b: CreateThemeRequest) => themesApi.create(b), onSuccess: done }),
    update: useMutation({ mutationFn: ({ id, body }: { id: string; body: UpdateThemeRequest }) => themesApi.update(id, body), onSuccess: done }),
    remove: useMutation({ mutationFn: (id: string) => themesApi.remove(id), onSuccess: () => done() }),
    uploadWallpaper: useMutation({ mutationFn: ({ id, file }: { id: string; file: File }) => themesApi.uploadWallpaper(id, file), onSuccess: done }),
    publish: useMutation({ mutationFn: ({ id, note }: { id: string; note: string }) => themesApi.publish(id, note), onSuccess: done }),
    discard: useMutation({ mutationFn: (id: string) => themesApi.discard(id), onSuccess: done }),
    restore: useMutation({ mutationFn: ({ id, version, note }: { id: string; version: number; note: string }) => themesApi.restore(id, version, note), onSuccess: done }),
    setHotels: useMutation({ mutationFn: ({ id, hotelIds }: { id: string; hotelIds: string[] }) => themesApi.setHotels(id, hotelIds), onSuccess: done }),
  };
}
