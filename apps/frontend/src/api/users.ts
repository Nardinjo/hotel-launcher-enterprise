import type { CreateUserRequest, Paginated, UpdateUserRequest, User } from '@hle/shared';
import { api } from './client';

export interface UserListParams {
  page: number;
  pageSize: number;
  sort: 'email' | 'fullName' | 'createdAt' | 'lastLoginAt' | 'status';
  order: 'asc' | 'desc';
  search?: string;
  status?: 'active' | 'disabled' | 'locked';
  roleId?: string;
}

export const usersApi = {
  list: (params: UserListParams) => api.get<Paginated<User>>('/users', { params }).then((r) => r.data),
  get: (id: string) => api.get<User>(`/users/${id}`).then((r) => r.data),
  create: (body: CreateUserRequest) => api.post<User>('/users', body).then((r) => r.data),
  update: (id: string, body: UpdateUserRequest) => api.patch<User>(`/users/${id}`, body).then((r) => r.data),
  remove: (id: string) => api.delete(`/users/${id}`).then(() => undefined),
  resetPassword: (id: string, password: string, mustChangePassword: boolean) =>
    api.post(`/users/${id}/reset-password`, { password, mustChangePassword }).then(() => undefined),
  unlock: (id: string) => api.post<User>(`/users/${id}/unlock`).then((r) => r.data),
  resetTwoFactor: (id: string) => api.post<User>(`/users/${id}/two-factor/reset`).then((r) => r.data),
  revokeSessions: (id: string) => api.post<{ revoked: number }>(`/users/${id}/revoke-sessions`).then((r) => r.data),
};
