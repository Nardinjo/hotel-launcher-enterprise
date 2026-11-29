import { db, type DbOrTrx } from '../database/knex.js';
import type { RoleRow } from '../models/role.model.js';

export class RoleRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  withTransaction(trx: DbOrTrx): RoleRepository {
    return new RoleRepository(trx);
  }

  findAll(): Promise<RoleRow[]> {
    return this.conn<RoleRow>('roles').select('*').orderBy([{ column: 'is_system', order: 'desc' }, { column: 'name', order: 'asc' }]);
  }

  findById(id: string): Promise<RoleRow | undefined> {
    return this.conn<RoleRow>('roles').where({ id }).first();
  }

  findByKey(key: string): Promise<RoleRow | undefined> {
    return this.conn<RoleRow>('roles').where({ key }).first();
  }

  findByIds(ids: string[]): Promise<RoleRow[]> {
    if (!ids.length) return Promise.resolve([]);
    return this.conn<RoleRow>('roles').whereIn('id', ids);
  }

  async insert(row: RoleRow): Promise<void> {
    await this.conn('roles').insert(row);
  }

  async update(id: string, patch: Partial<RoleRow>): Promise<void> {
    await this.conn('roles').where({ id }).update(patch);
  }

  async delete(id: string): Promise<number> {
    return this.conn('roles').where({ id }).delete();
  }

  async setPermissions(roleId: string, keys: readonly string[]): Promise<void> {
    await this.conn('role_permissions').where({ role_id: roleId }).delete();
    if (keys.length) {
      await this.conn('role_permissions').insert(keys.map((permission_key) => ({ role_id: roleId, permission_key })));
    }
  }

  async permissionsByRole(roleIds: string[]): Promise<Map<string, string[]>> {
    const map = new Map<string, string[]>(roleIds.map((id) => [id, []]));
    if (!roleIds.length) return map;
    const rows = (await this.conn('role_permissions')
      .whereIn('role_id', roleIds)
      .select('role_id', 'permission_key')
      .orderBy('permission_key')) as { role_id: string; permission_key: string }[];
    for (const r of rows) map.get(r.role_id)?.push(r.permission_key);
    return map;
  }

  async userCounts(roleIds: string[]): Promise<Map<string, number>> {
    const map = new Map<string, number>(roleIds.map((id) => [id, 0]));
    if (!roleIds.length) return map;
    const rows = (await this.conn('user_roles').whereIn('role_id', roleIds).groupBy('role_id').select('role_id').count({ total: '*' })) as {
      role_id: string;
      total: number | string;
    }[];
    for (const r of rows) map.set(r.role_id, Number(r.total));
    return map;
  }

  async userIdsWithRole(roleId: string): Promise<string[]> {
    const rows = (await this.conn('user_roles').where({ role_id: roleId }).select('user_id')) as { user_id: string }[];
    return rows.map((r) => r.user_id);
  }
}
