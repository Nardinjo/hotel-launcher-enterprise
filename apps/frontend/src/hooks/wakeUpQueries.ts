import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { WakeUpAlarmInput } from '@hle/shared';
import { wakeUpApi } from '../api/wakeUp';

export const wakeUpKeys = { list: (hotelId: string) => ['wake-up-alarms', hotelId] as const };

/** The hotel's wake-up alarms; refreshed every minute, since guests set them on their TVs. */
export const useWakeUpAlarms = (hotelId: string, enabled = true) =>
  useQuery({ queryKey: wakeUpKeys.list(hotelId), queryFn: () => wakeUpApi.list(hotelId), enabled: enabled && !!hotelId, refetchInterval: 60_000 });

export function useWakeUpMutations(hotelId: string) {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: wakeUpKeys.list(hotelId) });
  return {
    set: useMutation({ mutationFn: (p: { roomId: string; body: WakeUpAlarmInput }) => wakeUpApi.set(hotelId, p.roomId, p.body), onSuccess: done }),
    clear: useMutation({ mutationFn: (roomId: string) => wakeUpApi.clear(hotelId, roomId), onSuccess: done }),
  };
}
