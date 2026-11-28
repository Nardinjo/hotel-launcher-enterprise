import type { CreateRoleRequest, Permission, Role, UpdateRoleRequest } from '@hle/shared';
import { api } from './client';

export const rolesApi = {
  list: () => api.get<{ data: Role[] }>('/roles').then((r) => r.data.data),
  get: (id: string) => api.get<Role>(`/roles/${id}`).then((r) => r.data),
  create: (body: CreateRoleRequest) => api.post<Role>('/roles', body).then((r) => r.data),
  update: (id: string, body: UpdateRoleRequest) => api.patch<Role>(`/roles/${id}`, body).then((r) => r.data),
  remove: (id: string) => api.delete(`/roles/${id}`).then(() => undefined),
  permissions: () => api.get<{ data: Permission[] }>('/permissions').then((r) => r.data.data),
};
