import { randomUUID } from 'node:crypto';
import { PERMISSIONS, SYSTEM_ROLES } from '@hle/shared';
import type { Knex } from 'knex';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { PermissionRepository } from '../repositories/permission.repository.js';
import { RoleRepository } from '../repositories/role.repository.js';
import { UserRepository } from '../repositories/user.repository.js';
import { SUPER_ADMIN_ROLE_KEY } from '../services/access-guard.js';
import { auditService } from '../services/audit.service.js';
import { passwordService } from '../services/password.service.js';
import { systemContext } from '../services/request-context.js';
import { nowIso } from '../utils/time.js';
import { db } from './knex.js';
import { migrationSource } from './migrations/index.js';
import { resealAll } from '../security/encrypted-columns.js';

export async function migrateLatest(conn: Knex = db): Promise<string[]> {
  const [, applied] = (await conn.migrate.latest({ migrationSource })) as [number, string[]];
  return applied;
}

/**
 * Brings permissions and built-in roles in line with the code. Idempotent; runs on every start.
 * Built-in roles get their default permissions only when first created, so later edits by
 * administrators are kept. Super Administrator is always resynced to every permission.
 */
export async function syncAccessControl(conn: Knex = db): Promise<void> {
  await conn.transaction(async (trx) => {
    await new PermissionRepository(trx).sync(PERMISSIONS);
    const roles = new RoleRepository(trx);
    for (const [key, def] of Object.entries(SYSTEM_ROLES)) {
      let role = await roles.findByKey(key);
      if (!role) {
        const now = nowIso();
        role = { id: randomUUID(), key, name: def.name, description: def.description, is_system: true, created_at: now, updated_at: now };
        await roles.insert(role);
        await roles.setPermissions(role.id, def.permissions);
        logger.info({ role: key }, 'Created built-in role');
      } else if (key === SUPER_ADMIN_ROLE_KEY) {
        await roles.setPermissions(role.id, def.permissions);
      }
    }
  });
}

export interface AdminInput {
  email: string;
  password: string;
  fullName: string;
}

export async function createSuperAdmin(input: AdminInput, conn: Knex = db): Promise<string> {
  await passwordService.assertPolicy(input.password);
  const users = new UserRepository(conn);
  const email = input.email.trim().toLowerCase();
  if (await users.findByEmail(email)) throw new Error(`User ${email} already exists`);
  const role = await new RoleRepository(conn).findByKey(SUPER_ADMIN_ROLE_KEY);
  if (!role) throw new Error('Super Administrator role is missing; run the seed first');
  const now = nowIso();
  const id = randomUUID();
  const hash = await passwordService.hash(input.password);
  await conn.transaction(async (trx) => {
    const repo = users.withTransaction(trx);
    await repo.insert({
      id,
      email,
      full_name: input.fullName,
      password_hash: hash,
      status: 'active',
      must_change_password: false,
      all_hotels: true,
      failed_login_attempts: 0,
      locked_until: null,
      last_login_at: null,
      password_changed_at: now,
      created_at: now,
      updated_at: now,
    });
    await repo.setRoles(id, [role.id]);
    await auditService.record(systemContext, { action: 'user.create', entityType: 'user', entityId: id, metadata: { email, roles: [role.key], source: 'bootstrap' } }, trx);
  });
  return id;
}

/** Creates the first administrator from BOOTSTRAP_ADMIN_* when the database has no users. */
export async function bootstrapAdminIfEmpty(conn: Knex = db): Promise<void> {
  if ((await new UserRepository(conn).count()) > 0) return;
  if (!env.BOOTSTRAP_ADMIN_EMAIL || !env.BOOTSTRAP_ADMIN_PASSWORD) {
    logger.warn('No users exist. Set BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD, or run "npm run create-admin".');
    return;
  }
  await createSuperAdmin({ email: env.BOOTSTRAP_ADMIN_EMAIL, password: env.BOOTSTRAP_ADMIN_PASSWORD, fullName: env.BOOTSTRAP_ADMIN_NAME }, conn);
  logger.info({ email: env.BOOTSTRAP_ADMIN_EMAIL }, 'Created bootstrap Super Administrator');
}

export async function prepareDatabase(conn: Knex = db): Promise<void> {
  if (env.DB_CLIENT === 'postgres' && env.DB_SCHEMA) await conn.raw('CREATE SCHEMA IF NOT EXISTS ??', [env.DB_SCHEMA]);
  const applied = await migrateLatest(conn);
  if (applied.length) logger.info({ applied }, 'Applied database migrations');
  await syncAccessControl(conn);
  await bootstrapAdminIfEmpty(conn);
  await resealAll(conn);
}
