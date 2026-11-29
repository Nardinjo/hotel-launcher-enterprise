import type { CurrentUser, LoginRequest, LoginResponse, Session } from '@hle/shared';
import { api } from './client';

export const authApi = {
  login: (body: LoginRequest) => api.post<LoginResponse>('/auth/login', body).then((r) => r.data),
  logout: () => api.post('/auth/logout').then(() => undefined),
  logoutAll: () => api.post<{ revoked: number }>('/auth/logout-all').then((r) => r.data),
  me: () => api.get<CurrentUser>('/auth/me').then((r) => r.data),
  changePassword: (currentPassword: string, newPassword: string) =>
    api.post<CurrentUser>('/auth/change-password', { currentPassword, newPassword }).then((r) => r.data),
  sessions: () => api.get<{ data: Session[] }>('/auth/sessions').then((r) => r.data.data),
  revokeSession: (id: string) => api.delete(`/auth/sessions/${id}`).then(() => undefined),
};
