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

export interface Actor {
  ctx: RequestContext & { actorId: string };
  permissions: ReadonlySet<PermissionKey>;
}

export class UserService {
  constructor(
    private readonly users = new UserRepository(),
    private readonly roles = new RoleRepository(),
    private readonly tokens = new RefreshTokenRepository(),
    private readonly audit: AuditService = auditService,
  ) {}

  private async hydrate(rows: UserRow[]): Promise<User[]> {
    const roles = await this.users.rolesForUsers(rows.map((r) => r.id));
    return rows.map((r) => toUser(r, roles.get(r.id) ?? []));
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
    passwordService.assertPolicy(input.password);
    const roles = await this.resolveRoles(input.roleIds);
    await accessGuard.assertCanAssignRoles(actor.permissions, roles);

    const now = nowIso();
    const row: UserRow = {
      id: randomUUID(),
      email,
      full_name: input.fullName.trim(),
      password_hash: await passwordService.hash(input.password),
      status: 'active',
      must_change_password: input.mustChangePassword ?? true,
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
      await this.audit.record(actor.ctx, {
        action: 'user.create',
        entityType: 'user',
        entityId: row.id,
        metadata: { email, fullName: row.full_name, roles: roles.map((r) => r.key) },
      }, trx);
    });
    return this.get(row.id);
  }

  async update(actor: Actor, id: string, input: UpdateUserRequest): Promise<User> {
    const existing = await this.users.findById(id);
    if (!existing) throw Errors.notFound('User');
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

    if (!Object.keys(changes).length) return this.get(id);

    await db.transaction(async (trx) => {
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
    const roles = await this.roles.findByIds(((await this.users.rolesForUsers([id])).get(id) ?? []).map((r) => r.id));
    await accessGuard.assertCanAssignRoles(actor.permissions, roles);
    passwordService.assertPolicy(newPassword);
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

  async unlock(actor: Actor, id: string): Promise<User> {
    const existing = await this.users.findById(id);
    if (!existing) throw Errors.notFound('User');
    await this.users.update(id, { failed_login_attempts: 0, locked_until: null, updated_at: nowIso() });
    await this.audit.record(actor.ctx, { action: 'user.unlock', entityType: 'user', entityId: id });
    return this.get(id);
  }

  async revokeAllSessions(actor: Actor, id: string): Promise<number> {
    if (!(await this.users.findById(id))) throw Errors.notFound('User');
    const count = await this.tokens.revokeAllForUser(id, 'revoked_by_admin');
    eventBus.emit('session.revoked', { userId: id, reason: 'revoked_by_admin' });
    await this.audit.record(actor.ctx, { action: 'user.sessions_revoke', entityType: 'user', entityId: id, metadata: { revokedTokens: count } });
    return count;
  }
}

export const userService = new UserService();
