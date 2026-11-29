import { randomUUID } from 'node:crypto';
import type { CreateUserRequest, Paginated, PermissionKey, UpdateUserRequest, User } from '@hle/shared';
import { db } from '../database/knex.js';
import { toUser, type UserRow } from '../models/user.model.js';
import { RefreshTokenRepository } from '../repositories/refresh-token.repository.js';
import { RoleRepository } from '../repositories/role.repository.js';
import { UserRepository, type USER_SORT_COLUMNS, type UserListFilter } from '../repositories/user.repository.js';
import { eventBus } from '../realtime/event-bus.js';
import { Errors } from '../utils/errors.js';
import { nowIso } from '../utils/time.js';
import { accessGuard } from './access-guard.js';
import { auditService, type AuditService } from './audit.service.js';
import { passwordService } from './password.service.js';
import type { RequestContext } from './request-context.js';
import { ALL_HOTELS, scopeWithin, type HotelScope } from './hotel-scope.js';
import { TwoFactorRepository } from '../repositories/two-factor.repository.js';

export interface Actor {
  ctx: RequestContext & { actorId: string };
  permissions: ReadonlySet<PermissionKey>;
  hotelScope: HotelScope;
}

export class UserService {
  constructor(
    private readonly users = new UserRepository(),
    private readonly roles = new RoleRepository(),
    private readonly tokens = new RefreshTokenRepository(),
    private readonly audit: AuditService = auditService,
  ) {}

  private async hydrate(rows: UserRow[]): Promise<User[]> {
    const ids = rows.map((r) => r.id);
    const [roles, hotels] = await Promise.all([this.users.rolesForUsers(ids), this.users.hotelsForUsers(ids)]);
    return rows.map((r) => toUser(r, roles.get(r.id) ?? [], hotels.get(r.id) ?? []));
  }

  private async scopeOf(row: UserRow): Promise<HotelScope> {
    if (row.all_hotels) return ALL_HOTELS;
    return { all: false, hotelIds: new Set((await this.users.hotelsForUsers([row.id])).get(row.id) ?? []) };
  }

  /** Actors limited to some hotels may only manage users confined to those hotels. */
  private async assertCanManage(actor: Actor, target: UserRow): Promise<void> {
    if (!scopeWithin(await this.scopeOf(target), actor.hotelScope)) {
      throw Errors.forbidden('This user has access to hotels outside your scope');
    }
  }

  private async resolveHotelScope(actor: Actor, allHotels: boolean, hotelIds: string[]): Promise<HotelScope> {
    const scope: HotelScope = allHotels ? ALL_HOTELS : { all: false, hotelIds: new Set(hotelIds) };
    if (!scope.all && scope.hotelIds.size) {
      const found = (await db('hotels').whereIn('id', [...scope.hotelIds]).select('id')) as { id: string }[];
      if (found.length !== scope.hotelIds.size) throw Errors.validation([{ path: 'hotelIds', message: 'One or more hotels do not exist' }]);
    }
    if (!scopeWithin(scope, actor.hotelScope)) throw Errors.forbidden('You cannot grant access to hotels outside your scope');
    return scope;
  }

  list(filter: UserListFilter, page: { page: number; pageSize: number }, sort: keyof typeof USER_SORT_COLUMNS, order: 'asc' | 'desc'): Promise<Paginated<User>> {
    return this.users.list(filter, page, sort, order, (rows) => this.hydrate(rows));
  }

  async get(id: string): Promise<User> {
    const row = await this.users.findById(id);
    if (!row) throw Errors.notFound('User');
    return (await this.hydrate([row]))[0]!;
  }

  private async resolveRoles(roleIds: string[]) {
    const unique = [...new Set(roleIds)];
    const roles = await this.roles.findByIds(unique);
    if (roles.length !== unique.length) {
      const found = new Set(roles.map((r) => r.id));
      throw Errors.validation([{ path: 'roleIds', message: `Unknown role ids: ${unique.filter((id) => !found.has(id)).join(', ')}` }]);
    }
    return roles;
  }

  async create(actor: Actor, input: CreateUserRequest): Promise<User> {
    const email = input.email.trim().toLowerCase();
    if (await this.users.findByEmail(email)) throw Errors.conflict('A user with this email already exists');
    await passwordService.assertPolicy(input.password);
    const roles = await this.resolveRoles(input.roleIds);
    await accessGuard.assertCanAssignRoles(actor.permissions, roles);
    const scope = await this.resolveHotelScope(actor, input.allHotels ?? actor.hotelScope.all, input.hotelIds ?? (actor.hotelScope.all ? [] : [...actor.hotelScope.hotelIds]));

    const now = nowIso();
    const row: UserRow = {
      id: randomUUID(),
      email,
      full_name: input.fullName.trim(),
      password_hash: await passwordService.hash(input.password),
      status: 'active',
      must_change_password: input.mustChangePassword ?? true,
      all_hotels: scope.all,
      failed_login_attempts: 0,
      locked_until: null,
      last_login_at: null,
      password_changed_at: now,
      created_at: now,
      updated_at: now,
    };
    await db.transaction(async (trx) => {
      const repo = this.users.withTransaction(trx);
      await repo.insert(row);
      await repo.setRoles(row.id, roles.map((r) => r.id));
      if (!scope.all) await repo.setHotels(row.id, [...scope.hotelIds]);
      await this.audit.record(actor.ctx, {
        action: 'user.create',
        entityType: 'user',
        entityId: row.id,
        metadata: { email, fullName: row.full_name, roles: roles.map((r) => r.key), allHotels: scope.all, hotelIds: scope.all ? [] : [...scope.hotelIds] },
      }, trx);
    });
    return this.get(row.id);
  }

  async update(actor: Actor, id: string, input: UpdateUserRequest): Promise<User> {
    const existing = await this.users.findById(id);
    if (!existing) throw Errors.notFound('User');
    await this.assertCanManage(actor, existing);
    const isSelf = id === actor.ctx.actorId;
    const patch: Partial<UserRow> = {};
    const changes: Record<string, { from: unknown; to: unknown }> = {};

    if (input.email !== undefined) {
      const email = input.email.trim().toLowerCase();
      if (email !== existing.email) {
        const other = await this.users.findByEmail(email);
        if (other && other.id !== id) throw Errors.conflict('A user with this email already exists');
        patch.email = email;
        changes.email = { from: existing.email, to: email };
      }
    }
    if (input.fullName !== undefined && input.fullName.trim() !== existing.full_name) {
      patch.full_name = input.fullName.trim();
      changes.fullName = { from: existing.full_name, to: patch.full_name };
    }
    if (input.status !== undefined && input.status !== existing.status) {
      if (isSelf && input.status === 'disabled') throw Errors.badRequest('You cannot disable your own account');
      patch.status = input.status;
      changes.status = { from: existing.status, to: input.status };
    }

    let newRoleIds: string[] | undefined;
    if (input.roleIds !== undefined) {
      const current = ((await this.users.rolesForUsers([id])).get(id) ?? []).map((r) => r.id).sort();
      const next = [...new Set(input.roleIds)].sort();
      if (current.join() !== next.join()) {
        if (isSelf) throw Errors.badRequest('You cannot change your own roles');
        const roles = await this.resolveRoles(next);
        const added = roles.filter((r) => !current.includes(r.id));
        await accessGuard.assertCanAssignRoles(actor.permissions, added);
        // Removing roles can also be an escalation lever when the actor could not have granted them.
        const removed = await this.roles.findByIds(current.filter((rid) => !next.includes(rid)));
        await accessGuard.assertCanAssignRoles(actor.permissions, removed);
        newRoleIds = next;
        changes.roles = { from: current, to: next };
      }
    }

    let newScope: HotelScope | undefined;
    if (input.allHotels !== undefined || input.hotelIds !== undefined) {
      const current = await this.scopeOf(existing);
      const allHotels = input.allHotels ?? current.all;
      const hotelIds = input.hotelIds ?? (current.all ? [] : [...current.hotelIds]);
      const next = await this.resolveHotelScope(actor, allHotels, hotelIds);
      const same = next.all === current.all && (next.all || (!current.all && next.hotelIds.size === current.hotelIds.size && [...next.hotelIds].every((h) => current.hotelIds.has(h))));
      if (!same) {
        if (isSelf) throw Errors.badRequest('You cannot change your own hotel access');
        newScope = next;
        patch.all_hotels = next.all;
        changes.hotels = { from: current.all ? 'all' : [...current.hotelIds], to: next.all ? 'all' : [...next.hotelIds] };
      }
    }

    if (!Object.keys(changes).length) return this.get(id);

    await db.transaction(async (trx) => {
      if (newScope) await this.users.withTransaction(trx).setHotels(id, newScope.all ? [] : [...newScope.hotelIds]);
      const losingAccess = patch.status === 'disabled' || newRoleIds !== undefined;
      const repo = this.users.withTransaction(trx);
      if (newRoleIds !== undefined) await repo.setRoles(id, newRoleIds);
      if (Object.keys(patch).length) await repo.update(id, { ...patch, updated_at: nowIso() });
      if (losingAccess) await accessGuard.assertActiveSuperAdminExists(trx);
      if (patch.status === 'disabled') await this.tokens.withTransaction(trx).revokeAllForUser(id, 'user_disabled');
      await this.audit.record(actor.ctx, { action: 'user.update', entityType: 'user', entityId: id, metadata: { changes } }, trx);
    });
    eventBus.emit('user.access_changed', { userId: id });
    if (patch.status === 'disabled') eventBus.emit('session.revoked', { userId: id, reason: 'user_disabled' });
    return this.get(id);
  }

  async delete(actor: Actor, id: string): Promise<void> {
    const existing = await this.users.findById(id);
    if (!existing) throw Errors.notFound('User');
    if (id === actor.ctx.actorId) throw Errors.badRequest('You cannot delete your own account');
    await this.assertCanManage(actor, existing);
    const roles = await this.roles.findByIds(((await this.users.rolesForUsers([id])).get(id) ?? []).map((r) => r.id));
    await accessGuard.assertCanAssignRoles(actor.permissions, roles);
    await db.transaction(async (trx) => {
      await this.users.withTransaction(trx).delete(id);
      await accessGuard.assertActiveSuperAdminExists(trx);
      await this.audit.record(actor.ctx, { action: 'user.delete', entityType: 'user', entityId: id, metadata: { email: existing.email } }, trx);
    });
    eventBus.emit('session.revoked', { userId: id, reason: 'user_deleted' });
  }

  async resetPassword(actor: Actor, id: string, newPassword: string, mustChange = true): Promise<void> {
    const existing = await this.users.findById(id);
    if (!existing) throw Errors.notFound('User');
    await this.assertCanManage(actor, existing);
    const roles = await this.roles.findByIds(((await this.users.rolesForUsers([id])).get(id) ?? []).map((r) => r.id));
    await accessGuard.assertCanAssignRoles(actor.permissions, roles);
    await passwordService.assertPolicy(newPassword);
    const hash = await passwordService.hash(newPassword);
    const now = nowIso();
    await db.transaction(async (trx) => {
      await this.users.withTransaction(trx).update(id, {
        password_hash: hash,
        must_change_password: mustChange,
        password_changed_at: now,
        failed_login_attempts: 0,
        locked_until: null,
        updated_at: now,
      });
      await this.tokens.withTransaction(trx).revokeAllForUser(id, 'password_reset');
      await this.audit.record(actor.ctx, { action: 'user.password_reset', entityType: 'user', entityId: id, metadata: { mustChangePassword: mustChange } }, trx);
    });
    eventBus.emit('session.revoked', { userId: id, reason: 'password_reset' });
  }

  /**
   * Turns off a user's two-step sign-in (a lost phone) and ends their sessions; they set it up again
   * on the next sign-in if it is required. Same rules as a password reset.
   */
  async resetTwoFactor(actor: Actor, id: string): Promise<User> {
    const existing = await this.users.findById(id);
    if (!existing) throw Errors.notFound('User');
    if (id === actor.ctx.actorId) throw Errors.forbidden('Use My account to change your own two-step sign-in');
    await this.assertCanManage(actor, existing);
    const roles = await this.roles.findByIds(((await this.users.rolesForUsers([id])).get(id) ?? []).map((r) => r.id));
    await accessGuard.assertCanAssignRoles(actor.permissions, roles);
    if (!existing.totp_enabled_at) throw Errors.conflict('This user has not turned on two-step sign-in');
    await db.transaction(async (trx) => {
      await new TwoFactorRepository(trx).disable(id, nowIso());
      await this.tokens.withTransaction(trx).revokeAllForUser(id, 'two_factor_reset');
      await this.audit.record(actor.ctx, { action: 'user.two_factor_reset', entityType: 'user', entityId: id }, trx);
    });
    eventBus.emit('session.revoked', { userId: id, reason: 'two_factor_reset' });
    return this.get(id);
  }

  async unlock(actor: Actor, id: string): Promise<User> {
    const existing = await this.users.findById(id);
    if (!existing) throw Errors.notFound('User');
    await this.assertCanManage(actor, existing);
    await this.users.update(id, { failed_login_attempts: 0, locked_until: null, updated_at: nowIso() });
    await this.audit.record(actor.ctx, { action: 'user.unlock', entityType: 'user', entityId: id });
    return this.get(id);
  }

  async revokeAllSessions(actor: Actor, id: string): Promise<number> {
    const existing = await this.users.findById(id);
    if (!existing) throw Errors.notFound('User');
    await this.assertCanManage(actor, existing);
    const count = await this.tokens.revokeAllForUser(id, 'revoked_by_admin');
    eventBus.emit('session.revoked', { userId: id, reason: 'revoked_by_admin' });
    await this.audit.record(actor.ctx, { action: 'user.sessions_revoke', entityType: 'user', entityId: id, metadata: { revokedTokens: count } });
    return count;
  }
}

export const userService = new UserService();
