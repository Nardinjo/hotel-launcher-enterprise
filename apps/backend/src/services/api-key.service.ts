import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  API_KEY_EXCLUDED_PERMISSIONS,
  API_KEY_PREFIX,
  apiKeyStatus,
  isPermissionKey,
  type ApiKey,
  type ApiKeyInput,
  type CreatedApiKey,
  type PermissionKey,
} from '@hle/shared';
import { db } from '../database/knex.js';
import { ApiKeyRepository, type ApiKeyListRow } from '../repositories/api-key.repository.js';
import { HotelRepository } from '../repositories/hotel.repository.js';
import { Errors } from '../utils/errors.js';
import { nowIso, parseJson, toIso, toIsoRequired } from '../utils/time.js';
import { auditService } from './audit.service.js';
import { canAccessHotel, type HotelScope } from './hotel-scope.js';
import { principalService, type Principal } from './principal.service.js';
import type { RequestContext } from './request-context.js';
import type { Actor } from './user.service.js';

const ID_ALPHABET = 'abcdefghijkmnopqrstuvwxyz23456789';
const KEY_PATTERN = /^hle_([a-z2-9]{8})_([A-Za-z0-9_-]{43})$/;
/** Last-used time is written at most this often per key, not on every request. */
const TOUCH_EVERY_MS = 60_000;

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

function newPrefix(): string {
  const bytes = randomBytes(8);
  return API_KEY_PREFIX + [...bytes].map((b) => ID_ALPHABET[b % ID_ALPHABET.length]).join('');
}

function toApiKey(r: ApiKeyListRow, hotels: { id: string; name: string }[]): ApiKey {
  const expiresAt = toIso(r.expires_at);
  const revokedAt = toIso(r.revoked_at);
  return {
    id: r.id,
    name: r.name,
    prefix: r.prefix,
    permissions: (parseJson<string[]>(r.permissions) ?? []).filter(isPermissionKey),
    allHotels: Boolean(r.all_hotels),
    hotels,
    status: apiKeyStatus({ revokedAt, expiresAt }),
    expiresAt,
    lastUsedAt: toIso(r.last_used_at),
    lastUsedIp: r.last_used_ip,
    createdBy: r.created_by_email,
    createdAt: toIsoRequired(r.created_at),
    revokedAt,
  };
}

/**
 * API keys let other systems (a PMS, a BI tool) call the API. A key acts for the user who made it:
 * it holds the permissions and hotels chosen when it was made, and never more than that user can do
 * at the time of each request, so disabling the user or narrowing their role narrows the key too.
 */
export class ApiKeyService {
  private readonly touched = new Map<string, number>();

  constructor(
    private readonly repo = new ApiKeyRepository(),
    private readonly hotelRepo = new HotelRepository(),
  ) {}

  async list(): Promise<ApiKey[]> {
    const rows = await this.repo.list();
    const hotels = await this.repo.hotels(rows.map((r) => r.id));
    return rows.map((r) => toApiKey(r, hotels.get(r.id) ?? []));
  }

  private async load(id: string): Promise<ApiKey> {
    const row = await this.repo.find(id);
    if (!row) throw Errors.notFound('API key');
    return toApiKey(row, (await this.repo.hotels([id])).get(id) ?? []);
  }

  async create(actor: Actor, input: ApiKeyInput): Promise<CreatedApiKey> {
    const excluded = input.permissions.filter((p) => API_KEY_EXCLUDED_PERMISSIONS.includes(p));
    if (excluded.length) throw Errors.validation([{ path: 'permissions', message: `API keys cannot have ${excluded.join(', ')}` }]);
    const notHeld = input.permissions.filter((p) => !actor.permissions.has(p));
    if (notHeld.length) throw Errors.validation([{ path: 'permissions', message: `You do not have ${notHeld.join(', ')} yourself` }]);
    if (input.allHotels && !actor.hotelScope.all) throw Errors.validation([{ path: 'allHotels', message: 'You can only give a key the hotels you have' }]);
    const hotelIds = input.allHotels ? [] : [...new Set(input.hotelIds)];
    if (!input.allHotels && !hotelIds.length) throw Errors.validation([{ path: 'hotelIds', message: 'Choose at least one hotel' }]);
    for (const id of hotelIds) {
      if (!canAccessHotel(actor.hotelScope, id) || !(await this.hotelRepo.findById(id))) throw Errors.validation([{ path: 'hotelIds', message: 'Choose among your hotels' }]);
    }

    const prefix = newPrefix();
    const secret = `${prefix}_${randomBytes(32).toString('base64url')}`;
    const id = randomUUID();
    const now = new Date();
    await db.transaction(async (trx) => {
      await new ApiKeyRepository(trx).insert(
        {
          id,
          name: input.name,
          prefix,
          secret_hash: sha256(secret),
          permissions: JSON.stringify([...new Set(input.permissions)].sort()),
          all_hotels: input.allHotels,
          created_by: actor.ctx.actorId,
          created_at: now.toISOString(),
          expires_at: input.expiresInDays === null ? null : new Date(now.getTime() + input.expiresInDays * 86_400_000).toISOString(),
          last_used_at: null,
          last_used_ip: null,
          revoked_at: null,
          revoked_by: null,
        },
        hotelIds,
      );
      await auditService.record(actor.ctx, { action: 'apikey.create', entityType: 'api_key', entityId: id, metadata: { name: input.name, prefix, permissions: input.permissions, allHotels: input.allHotels, hotelIds, expiresInDays: input.expiresInDays } }, trx);
    });
    return { apiKey: await this.load(id), secret };
  }

  async revoke(actor: Actor, id: string): Promise<ApiKey> {
    const key = await this.load(id);
    if (key.revokedAt) throw Errors.conflict('This key is already revoked');
    await db.transaction(async (trx) => {
      await new ApiKeyRepository(trx).update(id, { revoked_at: nowIso(), revoked_by: actor.ctx.actorId });
      await auditService.record(actor.ctx, { action: 'apikey.revoke', entityType: 'api_key', entityId: id, metadata: { name: key.name, prefix: key.prefix } }, trx);
    });
    return this.load(id);
  }

  /**
   * The principal for a presented key, or an error that says no more than "invalid": a wrong,
   * revoked and expired key look alike to the caller.
   */
  async authenticate(presented: string, ctx: RequestContext): Promise<{ principal: Principal; apiKey: NonNullable<RequestContext['apiKey']> }> {
    const invalid = () => Errors.unauthorized('Invalid API key', 'INVALID_API_KEY');
    const match = KEY_PATTERN.exec(presented.trim());
    if (!match) throw invalid();
    const row = await this.repo.findByPrefix(`${API_KEY_PREFIX}${match[1]}`);
    const expected = Buffer.from(row?.secret_hash ?? '0'.repeat(64), 'hex');
    const actual = Buffer.from(sha256(presented.trim()), 'hex');
    if (!row || !timingSafeEqual(expected, actual)) throw invalid();
    if (apiKeyStatus({ revokedAt: toIso(row.revoked_at), expiresAt: toIso(row.expires_at) }) !== 'active') throw invalid();

    const owner = await principalService.forUser(row.created_by);
    if (!owner) throw invalid();
    const granted = (parseJson<string[]>(row.permissions) ?? []).filter(isPermissionKey);
    const permissions = new Set<PermissionKey>(granted.filter((p) => owner.permissions.has(p) && !API_KEY_EXCLUDED_PERMISSIONS.includes(p)));
    let hotelScope: HotelScope;
    if (row.all_hotels) hotelScope = owner.hotelScope;
    else {
      const ids = (await this.repo.hotelIds(row.id)).filter((h) => canAccessHotel(owner.hotelScope, h));
      hotelScope = { all: false, hotelIds: new Set(ids) };
    }

    const last = this.touched.get(row.id) ?? 0;
    if (Date.now() - last > TOUCH_EVERY_MS) {
      this.touched.set(row.id, Date.now());
      await this.repo.update(row.id, { last_used_at: nowIso(), last_used_ip: ctx.ipAddress });
    }
    return {
      principal: { user: owner.user, permissions, hotelScope, sessionId: `api-key:${row.id}`, apiKeyId: row.id },
      apiKey: { id: row.id, name: row.name, prefix: row.prefix },
    };
  }

  activeCount(): Promise<number> {
    return this.repo.activeCount(nowIso());
  }
}

export const apiKeyService = new ApiKeyService();
