import type { PermissionKey } from '@hle/shared';
import type { RoleRow } from '../models/role.model.js';
import { RoleRepository } from '../repositories/role.repository.js';
import type { DbOrTrx } from '../database/knex.js';
import { Errors } from '../utils/errors.js';

export const SUPER_ADMIN_ROLE_KEY = 'super_admin';

/**
 * Rules that stop administrators from escalating their own privileges or locking everyone out.
 */
export const accessGuard = {
  /** An actor may only grant permissions they hold themselves. */
  assertCanGrant(actorPermissions: ReadonlySet<PermissionKey>, granted: Iterable<string>): void {
    const missing = [...granted].filter((p) => !actorPermissions.has(p as PermissionKey));
    if (missing.length) {
      throw Errors.forbidden(`You cannot grant permissions you do not hold: ${missing.sort().join(', ')}`);
    }
  },

  async assertCanAssignRoles(actorPermissions: ReadonlySet<PermissionKey>, roles: RoleRow[], conn?: DbOrTrx): Promise<void> {
    const perms = await new RoleRepository(conn).permissionsByRole(roles.map((r) => r.id));
    accessGuard.assertCanGrant(actorPermissions, [...perms.values()].flat());
  },

  /**
   * At least one active Super Administrator must always remain. Call inside the transaction,
   * after applying the change, so the check sees the resulting state and can roll it back.
   */
  async assertActiveSuperAdminExists(conn: DbOrTrx): Promise<void> {
    const row = (await conn('users')
      .join('user_roles', 'user_roles.user_id', 'users.id')
      .join('roles', 'roles.id', 'user_roles.role_id')
      .where('roles.key', SUPER_ADMIN_ROLE_KEY)
      .andWhere('users.status', 'active')
      .countDistinct({ total: 'users.id' })
      .first()) as { total: number | string } | undefined;
    if (Number(row?.total ?? 0) < 1) {
      throw Errors.conflict('This change would leave the platform without an active Super Administrator');
    }
  },
};
