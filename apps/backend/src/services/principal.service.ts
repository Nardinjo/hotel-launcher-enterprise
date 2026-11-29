import type { PermissionKey } from '@hle/shared';
import { effectiveStatus, type UserRow } from '../models/user.model.js';
import { RefreshTokenRepository } from '../repositories/refresh-token.repository.js';
import { UserRepository } from '../repositories/user.repository.js';
import { eventBus } from '../realtime/event-bus.js';
import { Errors } from '../utils/errors.js';
import { ALL_HOTELS, type HotelScope } from './hotel-scope.js';

export interface Principal {
  user: UserRow;
  permissions: Set<PermissionKey>;
  sessionId: string;
  hotelScope: HotelScope;
  /** Set when an API key, not a signed-in session, authenticated the request. */
  apiKeyId?: string;
}

interface CacheEntry {
  principal: Principal;
  expiresAt: number;
}

/**
 * Resolves an access token's subject into a live principal. Results are cached briefly so a
 * busy dashboard doesn't hit the database on every request, and the cache is dropped as soon as
 * access changes, so disabling a user or revoking a session takes effect immediately on this node
 * and within CACHE_TTL_MS on others.
 */
export class PrincipalService {
  static readonly CACHE_TTL_MS = 10_000;
  private readonly cache = new Map<string, CacheEntry>();

  constructor(
    private readonly users = new UserRepository(),
    private readonly tokens = new RefreshTokenRepository(),
  ) {
    eventBus.on('user.access_changed', ({ userId }) => this.invalidateUser(userId));
    eventBus.on('session.revoked', ({ userId }) => this.invalidateUser(userId));
  }

  invalidateUser(userId: string): void {
    for (const key of this.cache.keys()) if (key.startsWith(`${userId}:`)) this.cache.delete(key);
  }

  /** The user's live access, without a session check; API keys act through it. */
  async forUser(userId: string): Promise<Omit<Principal, 'sessionId'> | null> {
    const user = await this.users.findById(userId);
    if (!user || effectiveStatus(user) !== 'active') return null;
    const permissions = new Set((await this.users.permissionsForUser(userId)) as PermissionKey[]);
    const hotelScope: HotelScope = user.all_hotels
      ? ALL_HOTELS
      : { all: false, hotelIds: new Set((await this.users.hotelsForUsers([userId])).get(userId) ?? []) };
    return { user, permissions, hotelScope };
  }

  async resolve(userId: string, sessionId: string): Promise<Principal> {
    const key = `${userId}:${sessionId}`;
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.principal;

    const user = await this.users.findById(userId);
    if (!user) throw Errors.unauthorized('Account no longer exists', 'INVALID_TOKEN');
    const status = effectiveStatus(user);
    if (status !== 'active') throw Errors.unauthorized(`Account is ${status}`, 'ACCOUNT_INACTIVE');

    const live = await this.tokens.activeForUser(userId);
    if (!live.some((t) => t.family_id === sessionId)) throw Errors.unauthorized('Session has ended', 'SESSION_REVOKED');

    const permissions = new Set((await this.users.permissionsForUser(userId)) as PermissionKey[]);
    const hotelScope: HotelScope = user.all_hotels
      ? ALL_HOTELS
      : { all: false, hotelIds: new Set((await this.users.hotelsForUsers([userId])).get(userId) ?? []) };
    const principal: Principal = { user, permissions, sessionId, hotelScope };
    this.cache.set(key, { principal, expiresAt: Date.now() + PrincipalService.CACHE_TTL_MS });
    if (this.cache.size > 10_000) this.cache.delete(this.cache.keys().next().value!);
    return principal;
  }
}

export const principalService = new PrincipalService();
