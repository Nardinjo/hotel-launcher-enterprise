import axios, { AxiosError, type AxiosRequestConfig } from 'axios';
import { API_PREFIX, type ApiErrorBody } from '@hle/shared';
import { sessionStore } from '../services/session';
import { readCookie } from '../utils/cookies';

export const api = axios.create({ baseURL: API_PREFIX, withCredentials: true, timeout: 30_000 });

api.interceptors.request.use((config) => {
  const token = sessionStore.accessToken;
  if (token) config.headers.set('Authorization', `Bearer ${token}`);
  const csrf = readCookie('hle_csrf');
  if (csrf) config.headers.set('X-CSRF-Token', csrf);
  return config;
});

const RETRYABLE_AUTH_CODES = new Set(['TOKEN_EXPIRED', 'INVALID_TOKEN']);

const ACCOUNT_HELD_CODES = new Set(['PASSWORD_CHANGE_REQUIRED', 'TWO_FACTOR_SETUP_REQUIRED']);

api.interceptors.response.use(undefined, async (error: AxiosError<ApiErrorBody>) => {
  const original = error.config as (AxiosRequestConfig & { _retried?: boolean }) | undefined;
  const code = error.response?.data?.error?.code;
  if (error.response?.status === 401 && original && !original._retried && code && RETRYABLE_AUTH_CODES.has(code)) {
    original._retried = true;
    const session = await sessionStore.refresh();
    if (session) return api.request(original);
  } else if (error.response?.status === 401 && code && ['SESSION_REVOKED', 'ACCOUNT_INACTIVE', 'SESSION_EXPIRED'].includes(code)) {
    sessionStore.set(null, false);
  } else if (error.response?.status === 403 && code && ACCOUNT_HELD_CODES.has(code)) {
    // The rules changed during this session (an administrator now requires two-step sign-in):
    // reload the user, so the app moves to the page that sorts it out.
    await sessionStore.refresh().catch(() => null);
  }
  throw error;
});

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number | null,
    public readonly code: string,
    public readonly details?: { path: string; message: string }[],
  ) {
    super(message);
  }
}

export function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  if (axios.isAxiosError<ApiErrorBody>(err)) {
    if (!err.response) return new ApiError('Cannot reach the server. Check your connection.', null, 'NETWORK_ERROR');
    const body = err.response.data?.error;
    return new ApiError(body?.message ?? err.message, err.response.status, body?.code ?? 'UNKNOWN', body?.details as ApiError['details']);
  }
  return new ApiError(err instanceof Error ? err.message : 'Unexpected error', null, 'UNKNOWN');
}

/** Human-readable message including field-level validation details. */
export function errorMessage(err: unknown): string {
  const e = toApiError(err);
  if (e.details?.length) return `${e.message}: ${e.details.map((d) => (d.path ? `${d.path} – ${d.message}` : d.message)).join('; ')}`;
  return e.message;
}
