/** The REST API as a signed-in administrator, for the load test and the test suites' set-up. */
import { API_PREFIX } from '@hle/shared';

export class AdminClient {
  private constructor(
    readonly server: string,
    readonly accessToken: string,
  ) {}

  /** Signs in with a password; an account with two-step sign-in cannot be used here. */
  static async signIn(server: string, email: string, password: string): Promise<AdminClient> {
    const res = await fetch(`${server}${API_PREFIX}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
    const body = (await res.json()) as { accessToken?: string; challengeToken?: string };
    if (!res.ok || !body.accessToken) throw new Error(body.challengeToken ? 'This administrator has two-step sign-in; use one without it.' : `Sign-in failed: ${res.status}`);
    return new AdminClient(server, body.accessToken);
  }

  async request<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.server}${API_PREFIX}${path}`, {
      method,
      headers: { authorization: `Bearer ${this.accessToken}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`);
    return (text ? JSON.parse(text) : undefined) as T;
  }

  /** A new hotel and an enrollment code for `tvs` TVs, valid for an hour. */
  async hotelWithCode(input: { name: string; code: string; timezone?: string }, tvs = 1): Promise<{ hotel: { id: string; name: string }; code: string }> {
    const hotel = await this.request<{ id: string; name: string }>('POST', '/hotels', { timezone: 'UTC', ...input });
    const { code } = await this.request<{ code: string }>('POST', `/hotels/${hotel.id}/enrollment-codes`, { label: 'Test', maxUses: Math.max(tvs, 1), expiresInHours: 1 });
    return { hotel, code };
  }
}
