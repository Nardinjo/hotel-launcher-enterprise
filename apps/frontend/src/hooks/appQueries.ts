import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateAppRequest, HotelAppInput, UpdateAppRequest } from '@hle/shared';
import { appsApi } from '../api/apps';

export const appKeys = {
  all: ['apps'] as const,
  list: ['apps', 'list'] as const,
  app: (id: string) => ['apps', 'app', id] as const,
  installs: (id: string, hotelId: string) => ['apps', 'installs', id, hotelId] as const,
  hotel: (hotelId: string) => ['apps', 'hotel', hotelId] as const,
};

export const useApps = () => useQuery({ queryKey: appKeys.list, queryFn: appsApi.list });
export const useApp = (id: string) => useQuery({ queryKey: appKeys.app(id), queryFn: () => appsApi.get(id), enabled: !!id });
/** TVs report as they go, so the list refreshes while it is open. */
export const useAppInstalls = (id: string, hotelId = '') =>
  useQuery({ queryKey: appKeys.installs(id, hotelId), queryFn: () => appsApi.installs(id, hotelId || undefined), enabled: !!id, refetchInterval: 15_000 });
export const useHotelApps = (hotelId: string, enabled = true) => useQuery({ queryKey: appKeys.hotel(hotelId), queryFn: () => appsApi.hotelApps(hotelId), enabled: enabled && !!hotelId });

export function useAppMutations() {
  const qc = useQueryClient();
  const done = () => void qc.invalidateQueries({ queryKey: appKeys.all });
  return {
    create: useMutation({ mutationFn: (b: CreateAppRequest) => appsApi.create(b), onSuccess: done }),
    upload: useMutation({
      mutationFn: ({ file, notes, onProgress }: { file: File; notes: string; onProgress?: (f: number) => void }) => appsApi.upload(file, notes, onProgress),
      onSuccess: done,
    }),
    update: useMutation({ mutationFn: ({ id, body }: { id: string; body: UpdateAppRequest }) => appsApi.update(id, body), onSuccess: done }),
    remove: useMutation({ mutationFn: (id: string) => appsApi.remove(id), onSuccess: done }),
    setIcon: useMutation({ mutationFn: ({ id, file }: { id: string; file: File }) => appsApi.setIcon(id, file), onSuccess: done }),
    removeRelease: useMutation({ mutationFn: ({ id, releaseId }: { id: string; releaseId: string }) => appsApi.removeRelease(id, releaseId), onSuccess: done }),
    setHotels: useMutation({ mutationFn: ({ id, hotels }: { id: string; hotels: HotelAppInput[] }) => appsApi.setHotels(id, hotels), onSuccess: done }),
    setOrder: useMutation({ mutationFn: ({ hotelId, appIds }: { hotelId: string; appIds: string[] }) => appsApi.setOrder(hotelId, appIds), onSuccess: done }),
  };
}
