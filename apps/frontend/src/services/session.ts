import axios from 'axios';
import { API_PREFIX, type LoginResponse } from '@hle/shared';
import { readCookie } from '../utils/cookies';

type Listener = (session: LoginResponse | null) => void;

/**
 * Holds the access token in memory only (never in storage) and refreshes it through the
 * httpOnly refresh cookie. Refreshes are single-flight within a tab and serialised across tabs
 * with the Web Locks API, so concurrent tabs don't trip refresh-token reuse detection.
 */
class SessionStore {
  private session: LoginResponse | null = null;
  private inflight: Promise<LoginResponse | null> | null = null;
  private listeners = new Set<Listener>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('hle-session') : null;

  constructor() {
    this.channel?.addEventListener('message', (event: MessageEvent<{ type: string }>) => {
      if (event.data?.type === 'logout') this.set(null, false);
    });
  }

  get current(): LoginResponse | null {
    return this.session;
  }

  get accessToken(): string | null {
    return this.session?.accessToken ?? null;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  set(session: LoginResponse | null, broadcast = true): void {
    this.session = session;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (session) {
      const msUntilRefresh = new Date(session.accessTokenExpiresAt).getTime() - Date.now() - 60_000;
      this.timer = setTimeout(() => void this.refresh(), Math.max(5_000, msUntilRefresh));
    } else if (broadcast) {
      this.channel?.postMessage({ type: 'logout' });
    }
    for (const l of this.listeners) l(session);
  }

  updateUser(user: LoginResponse['user']): void {
    if (this.session) this.set({ ...this.session, user }, false);
  }

  refresh(): Promise<LoginResponse | null> {
    this.inflight ??= this.withLock(() => this.doRefresh()).finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async withLock<T>(fn: () => Promise<T>): Promise<T> {
    if (typeof navigator !== 'undefined' && navigator.locks?.request) {
      return navigator.locks.request('hle-refresh', fn) as Promise<T>;
    }
    return fn();
  }

  private async doRefresh(attempt = 0): Promise<LoginResponse | null> {
    const csrf = readCookie('hle_csrf');
    if (!csrf) {
      this.set(null, false);
      return null;
    }
    try {
      const res = await axios.post<LoginResponse>(`${API_PREFIX}/auth/refresh`, null, {
        withCredentials: true,
        headers: { 'X-CSRF-Token': csrf },
      });
      this.set(res.data, false);
      return res.data;
    } catch (err) {
      const code = axios.isAxiosError(err) ? (err.response?.data as { error?: { code?: string } })?.error?.code : undefined;
      if (code === 'REFRESH_RACE' && attempt < 2) {
        await new Promise((r) => setTimeout(r, 300));
        return this.doRefresh(attempt + 1);
      }
      if (axios.isAxiosError(err) && !err.response) throw err;
      this.set(null, false);
      return null;
    }
  }
}

export const sessionStore = new SessionStore();
