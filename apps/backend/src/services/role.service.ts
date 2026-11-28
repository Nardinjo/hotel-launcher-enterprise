import { randomUUID } from 'node:crypto';
import { PERMISSIONS, isPermissionKey, type CreateRoleRequest, type Permission, type PermissionKey, type Role, type UpdateRoleRequest } from '@hle/shared';
import { db } from '../database/knex.js';
import type { RoleRow } from '../models/role.model.js';
import { RoleRepository } from '../repositories/role.repository.js';
import { eventBus } from '../realtime/event-bus.js';
import { Errors } from '../utils/errors.js';
import { nowIso, toIsoRequired } from '../utils/time.js';
import { accessGuard, SUPER_ADMIN_ROLE_KEY } from './access-guard.js';
import { auditService, type AuditService } from './audit.service.js';
import type { Actor } from './user.service.js';

export class RoleService {
  constructor(
    private readonly roles = new RoleRepository(),
    private readonly audit: AuditService = auditService,
  ) {}

  permissionsCatalog(): Permission[] {
    return PERMISSIONS;
  }

  private async hydrate(rows: RoleRow[]): Promise<Role[]> {
    const ids = rows.map((r) => r.id);
    const [perms, counts] = await Promise.all([this.roles.permissionsByRole(ids), this.roles.userCounts(ids)]);
    return rows.map((r) => ({
      id: r.id,
      key: r.key,
      name: r.name,
      description: r.description,
      isSystem: Boolean(r.is_system),
      permissions: (perms.get(r.id) ?? []) as PermissionKey[],
      userCount: counts.get(r.id) ?? 0,
      createdAt: toIsoRequired(r.created_at),
      updatedAt: toIsoRequired(r.updated_at),
    }));
  }

  async list(): Promise<Role[]> {
    return this.hydrate(await this.roles.findAll());
  }

  async get(id: string): Promise<Role> {
    const row = await this.roles.findById(id);
    if (!row) throw Errors.notFound('Role');
    return (await this.hydrate([row]))[0]!;
  }

  private normalizePermissions(keys: readonly string[]): PermissionKey[] {
    const unknown = keys.filter((k) => !isPermissionKey(k));
    if (unknown.length) throw Errors.validation([{ path: 'permissions', message: `Unknown permissions: ${unknown.join(', ')}` }]);
    return [...new Set(keys as PermissionKey[])].sort();
  }

  async create(actor: Actor, input: Omit<CreateRoleRequest, 'permissions'> & { permissions: string[] }): Promise<Role> {
    if (await this.roles.findByKey(input.key)) throw Errors.conflict('A role with this key already exists');
    const permissions = this.normalizePermissions(input.permissions);
    accessGuard.assertCanGrant(actor.permissions, permissions);
    const now = nowIso();
    const row: RoleRow = {
      id: randomUUID(),
      key: input.key,
      name: input.name.trim(),
      description: input.description?.trim() ?? '',
      is_system: false,
      created_at: now,
      updated_at: now,
    };
    await db.transaction(async (trx) => {
      const repo = this.roles.withTransaction(trx);
      await repo.insert(row);
      await repo.setPermissions(row.id, permissions);
      await this.audit.record(actor.ctx, { action: 'role.create', entityType: 'role', entityId: row.id, metadata: { key: row.key, name: row.name, permissions } }, trx);
    });
    return this.get(row.id);
  }

  async update(actor: Actor, id: string, input: Omit<UpdateRoleRequest, 'permissions'> & { permissions?: string[] }): Promise<Role> {
    const existing = await this.roles.findById(id);
    if (!existing) throw Errors.notFound('Role');
    const current = (await this.roles.permissionsByRole([id])).get(id) ?? [];
    const patch: Partial<RoleRow> = {};
    const changes: Record<string, unknown> = {};

    if (input.name !== undefined && input.name.trim() !== existing.name) {
      patch.name = input.name.trim();
      changes.name = { from: existing.name, to: patch.name };
    }
    if (input.description !== undefined && input.description.trim() !== existing.description) {
      patch.description = input.description.trim();
      changes.description = { from: existing.description, to: patch.description };
    }

    let nextPermissions: PermissionKey[] | undefined;
    if (input.permissions !== undefined) {
      const next = this.normalizePermissions(input.permissions);
      if (next.join() !== [...current].sort().join()) {
        if (existing.key === SUPER_ADMIN_ROLE_KEY) throw Errors.badRequest('The Super Administrator role always holds every permission');
        const added = next.filter((p) => !current.includes(p));
        const removed = current.filter((p) => !next.includes(p as PermissionKey));
        accessGuard.assertCanGrant(actor.permissions, [...added, ...removed]);
        nextPermissions = next;
        changes.permissions = { added, removed };
      }
    }

    if (!Object.keys(changes).length) return this.get(id);

    await db.transaction(async (trx) => {
      const repo = this.roles.withTransaction(trx);
      await repo.update(id, { ...patch, updated_at: nowIso() });
      if (nextPermissions) await repo.setPermissions(id, nextPermissions);
      await this.audit.record(actor.ctx, { action: 'role.update', entityType: 'role', entityId: id, metadata: { key: existing.key, changes } }, trx);
    });
    if (nextPermissions) for (const userId of await this.roles.userIdsWithRole(id)) eventBus.emit('user.access_changed', { userId });
    return this.get(id);
  }

  async delete(actor: Actor, id: string): Promise<void> {
    const existing = await this.roles.findById(id);
    if (!existing) throw Errors.notFound('Role');
    if (existing.is_system) throw Errors.badRequest('Built-in roles cannot be deleted');
    const holders = await this.roles.userIdsWithRole(id);
    if (holders.length) throw Errors.conflict(`This role is assigned to ${holders.length} user(s). Reassign them first.`, { userCount: holders.length });
    const perms = (await this.roles.permissionsByRole([id])).get(id) ?? [];
    accessGuard.assertCanGrant(actor.permissions, perms);
    await db.transaction(async (trx) => {
      await this.roles.withTransaction(trx).delete(id);
      await this.audit.record(actor.ctx, { action: 'role.delete', entityType: 'role', entityId: id, metadata: { key: existing.key, name: existing.name } }, trx);
    });
  }
}

export const roleService = new RoleService();
