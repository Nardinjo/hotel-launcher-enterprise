import type { RoleSummary } from '@hle/shared';
import { db, type DbOrTrx } from '../database/knex.js';
import type { UserRow } from '../models/user.model.js';
import { paginate, whereILike, type PageRequest } from '../utils/pagination.js';

export interface UserListFilter {
  search?: string;
  status?: 'active' | 'disabled' | 'locked';
  roleId?: string;
}

export const USER_SORT_COLUMNS = {
  email: 'users.email',
  fullName: 'users.full_name',
  createdAt: 'users.created_at',
  lastLoginAt: 'users.last_login_at',
  status: 'users.status',
} as const;

export class UserRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  withTransaction(trx: DbOrTrx): UserRepository {
    return new UserRepository(trx);
  }

  findById(id: string): Promise<UserRow | undefined> {
    return this.conn<UserRow>('users').where({ id }).first();
  }

  findByEmail(email: string): Promise<UserRow | undefined> {
    return this.conn<UserRow>('users').where({ email: email.toLowerCase() }).first();
  }

  async count(): Promise<number> {
    const row = (await this.conn('users').count({ total: '*' }).first()) as { total: number | string } | undefined;
    return Number(row?.total ?? 0);
  }

  async insert(row: UserRow): Promise<void> {
    await this.conn('users').insert(row);
  }

  async update(id: string, patch: Partial<UserRow>): Promise<void> {
    await this.conn('users').where({ id }).update(patch);
  }

  async delete(id: string): Promise<number> {
    return this.conn('users').where({ id }).delete();
  }

  async setRoles(userId: string, roleIds: string[]): Promise<void> {
    await this.conn('user_roles').where({ user_id: userId }).delete();
    if (roleIds.length) {
      await this.conn('user_roles').insert(roleIds.map((role_id) => ({ user_id: userId, role_id })));
    }
  }

  async setHotels(userId: string, hotelIds: string[]): Promise<void> {
    await this.conn('user_hotels').where({ user_id: userId }).delete();
    if (hotelIds.length) {
      await this.conn('user_hotels').insert(hotelIds.map((hotel_id) => ({ user_id: userId, hotel_id })));
    }
  }

  async hotelsForUsers(userIds: string[]): Promise<Map<string, string[]>> {
    const result = new Map<string, string[]>(userIds.map((id) => [id, []]));
    if (!userIds.length) return result;
    const rows = (await this.conn('user_hotels').whereIn('user_id', userIds).select('user_id', 'hotel_id')) as { user_id: string; hotel_id: string }[];
    for (const r of rows) result.get(r.user_id)?.push(r.hotel_id);
    return result;
  }

  async rolesForUsers(userIds: string[]): Promise<Map<string, RoleSummary[]>> {
    const result = new Map<string, RoleSummary[]>(userIds.map((id) => [id, []]));
    if (!userIds.length) return result;
    const rows = (await this.conn('user_roles')
      .join('roles', 'roles.id', 'user_roles.role_id')
      .whereIn('user_roles.user_id', userIds)
      .select('user_roles.user_id as userId', 'roles.id', 'roles.key', 'roles.name')
      .orderBy('roles.name')) as (RoleSummary & { userId: string })[];
    for (const { userId, ...role } of rows) result.get(userId)?.push(role);
    return result;
  }

  async permissionsForUser(userId: string): Promise<string[]> {
    const rows = (await this.conn('user_roles')
      .join('role_permissions', 'role_permissions.role_id', 'user_roles.role_id')
      .where('user_roles.user_id', userId)
      .distinct('role_permissions.permission_key as key')) as { key: string }[];
    return rows.map((r) => r.key).sort();
  }

  /** Counts active users holding a given permission, optionally excluding one user. */
  async countActiveWithPermission(permission: string, excludeUserId?: string): Promise<number> {
    const q = this.conn('users')
      .join('user_roles', 'user_roles.user_id', 'users.id')
      .join('role_permissions', 'role_permissions.role_id', 'user_roles.role_id')
      .where('role_permissions.permission_key', permission)
      .andWhere('users.status', 'active');
    if (excludeUserId) q.andWhereNot('users.id', excludeUserId);
    const row = (await q.countDistinct({ total: 'users.id' }).first()) as { total: number | string } | undefined;
    return Number(row?.total ?? 0);
  }

  list<Out>(
    filter: UserListFilter,
    page: PageRequest,
    sort: keyof typeof USER_SORT_COLUMNS,
    order: 'asc' | 'desc',
    map: (rows: UserRow[]) => Promise<Out[]>,
  ) {
    const now = new Date().toISOString();
    const q = this.conn('users').select('users.*');
    if (filter.search) {
      const term = filter.search;
      q.where((w) => {
        whereILike(w, 'users.email', term);
        whereILike(w, 'users.full_name', term);
      });
    }
    if (filter.status === 'disabled') q.where('users.status', 'disabled');
    if (filter.status === 'locked') q.where('users.status', 'active').andWhere('users.locked_until', '>', now);
    if (filter.status === 'active') {
      q.where('users.status', 'active').andWhere((w) => w.whereNull('users.locked_until').orWhere('users.locked_until', '<=', now));
    }
    if (filter.roleId) {
      q.whereExists((sub) => sub.select(1).from('user_roles').whereRaw('user_roles.user_id = users.id').andWhere('user_roles.role_id', filter.roleId!));
    }
    return paginate<UserRow, Out>(q, page, [{ column: USER_SORT_COLUMNS[sort], order }, { column: 'users.id', order: 'asc' }], map);
  }
}
