import type { CommandBatch, CommandStatus, CreateCommandRequest, DeviceCommand, Paginated } from '@hle/shared';
import { api } from './client';

export interface BatchListParams {
  page: number;
  pageSize: number;
  hotelId?: string;
}

export const commandsApi = {
  create: (b: CreateCommandRequest) => api.post<CommandBatch>('/commands', b).then((r) => r.data),
  list: (p: BatchListParams) => api.get<Paginated<CommandBatch>>('/commands', { params: p }).then((r) => r.data),
  get: (id: string) => api.get<CommandBatch>(`/commands/${id}`).then((r) => r.data),
  devices: (id: string, p: { page: number; pageSize: number; status?: CommandStatus }) =>
    api.get<Paginated<DeviceCommand>>(`/commands/${id}/devices`, { params: p }).then((r) => r.data),
  cancel: (id: string) => api.post<CommandBatch>(`/commands/${id}/cancel`).then((r) => r.data),
  forDevice: (deviceId: string, p: { page: number; pageSize: number }) =>
    api.get<Paginated<DeviceCommand>>(`/devices/${deviceId}/commands`, { params: p }).then((r) => r.data),
};
