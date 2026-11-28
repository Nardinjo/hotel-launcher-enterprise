import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CommandStatus, CreateCommandRequest } from '@hle/shared';
import { commandsApi, type BatchListParams } from '../api/commands';

export const commandKeys = {
  all: ['commands'] as const,
  list: (p: BatchListParams) => ['commands', 'list', p] as const,
  batch: (id: string) => ['commands', 'batch', id] as const,
  batchDevices: (id: string, status: CommandStatus | undefined, page: number) => ['commands', 'batch', id, 'devices', status ?? 'all', page] as const,
  device: (deviceId: string) => ['commands', 'device', deviceId] as const,
};

export const useCommandBatches = (p: BatchListParams) =>
  useQuery({ queryKey: commandKeys.list(p), queryFn: () => commandsApi.list(p), placeholderData: keepPreviousData });
export const useCommandBatch = (id: string | null) =>
  useQuery({ queryKey: commandKeys.batch(id ?? ''), queryFn: () => commandsApi.get(id!), enabled: !!id });
export const useBatchCommands = (id: string | null, status: CommandStatus | undefined, page: number, pageSize = 50) =>
  useQuery({ queryKey: commandKeys.batchDevices(id ?? '', status, page), queryFn: () => commandsApi.devices(id!, { page, pageSize, status }), enabled: !!id, placeholderData: keepPreviousData });
export const useDeviceCommands = (deviceId: string | null, pageSize = 5) =>
  useQuery({ queryKey: commandKeys.device(deviceId ?? ''), queryFn: () => commandsApi.forDevice(deviceId!, { page: 1, pageSize }), enabled: !!deviceId });

export function useCommandMutations() {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: commandKeys.all });
  return {
    send: useMutation({ mutationFn: (b: CreateCommandRequest) => commandsApi.create(b), onSuccess: done }),
    cancel: useMutation({ mutationFn: (id: string) => commandsApi.cancel(id), onSuccess: done }),
  };
}
