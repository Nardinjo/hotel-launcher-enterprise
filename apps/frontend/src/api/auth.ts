import type { CurrentUser, LoginRequest, LoginResponse, LoginResult, RecoveryCodes, Session, TwoFactorSetup, TwoFactorStatus } from '@hle/shared';
import { api } from './client';

export const authApi = {
  login: (body: LoginRequest) => api.post<LoginResult>('/auth/login', body).then((r) => r.data),
  loginTwoFactor: (challengeToken: string, code: string) => api.post<LoginResponse>('/auth/login/two-factor', { challengeToken, code }).then((r) => r.data),
  logout: () => api.post('/auth/logout').then(() => undefined),
  logoutAll: () => api.post<{ revoked: number }>('/auth/logout-all').then((r) => r.data),
  me: () => api.get<CurrentUser>('/auth/me').then((r) => r.data),
  changePassword: (currentPassword: string, newPassword: string) =>
    api.post<CurrentUser>('/auth/change-password', { currentPassword, newPassword }).then((r) => r.data),
  sessions: () => api.get<{ data: Session[] }>('/auth/sessions').then((r) => r.data.data),
  revokeSession: (id: string) => api.delete(`/auth/sessions/${id}`).then(() => undefined),
};

export const twoFactorApi = {
  status: () => api.get<TwoFactorStatus>('/auth/two-factor').then((r) => r.data),
  setup: (password: string) => api.post<TwoFactorSetup>('/auth/two-factor/setup', { password }).then((r) => r.data),
  enable: (code: string) => api.post<RecoveryCodes>('/auth/two-factor/enable', { code }).then((r) => r.data),
  disable: (password: string) => api.post('/auth/two-factor/disable', { password }).then(() => undefined),
  recoveryCodes: (password: string) => api.post<RecoveryCodes>('/auth/two-factor/recovery-codes', { password }).then((r) => r.data),
};
