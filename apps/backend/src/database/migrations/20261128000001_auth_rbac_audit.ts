import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('users', (t) => {
    t.uuid('id').primary();
    t.string('email', 254).notNullable().unique();
    t.string('full_name', 120).notNullable();
    t.string('password_hash', 255).notNullable();
    t.string('status', 16).notNullable().defaultTo('active');
    t.boolean('must_change_password').notNullable().defaultTo(false);
    t.integer('failed_login_attempts').notNullable().defaultTo(0);
    t.timestamp('locked_until', { useTz: true }).nullable();
    t.timestamp('last_login_at', { useTz: true }).nullable();
    t.timestamp('password_changed_at', { useTz: true }).notNullable();
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.timestamp('updated_at', { useTz: true }).notNullable();
    t.index(['status']);
  });

  await knex.schema.createTable('roles', (t) => {
    t.uuid('id').primary();
    t.string('key', 64).notNullable().unique();
    t.string('name', 120).notNullable();
    t.string('description', 500).notNullable().defaultTo('');
    t.boolean('is_system').notNullable().defaultTo(false);
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.timestamp('updated_at', { useTz: true }).notNullable();
  });

  await knex.schema.createTable('permissions', (t) => {
    t.string('key', 96).primary();
    t.string('group', 64).notNullable();
    t.string('description', 255).notNullable();
  });

  await knex.schema.createTable('role_permissions', (t) => {
    t.uuid('role_id').notNullable().references('id').inTable('roles').onDelete('CASCADE');
    t.string('permission_key', 96).notNullable().references('key').inTable('permissions').onDelete('CASCADE');
    t.primary(['role_id', 'permission_key']);
  });

  await knex.schema.createTable('user_roles', (t) => {
    t.uuid('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    t.uuid('role_id').notNullable().references('id').inTable('roles').onDelete('CASCADE');
    t.primary(['user_id', 'role_id']);
    t.index(['role_id']);
  });

  await knex.schema.createTable('refresh_tokens', (t) => {
    t.uuid('id').primary();
    t.uuid('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    t.uuid('family_id').notNullable();
    t.string('token_hash', 64).notNullable().unique();
    t.timestamp('expires_at', { useTz: true }).notNullable();
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.timestamp('last_used_at', { useTz: true }).notNullable();
    t.timestamp('revoked_at', { useTz: true }).nullable();
    t.string('revoked_reason', 64).nullable();
    t.uuid('replaced_by_id').nullable();
    t.string('user_agent', 512).nullable();
    t.string('ip_address', 64).nullable();
    t.index(['user_id']);
    t.index(['family_id']);
    t.index(['expires_at']);
  });

  await knex.schema.createTable('audit_logs', (t) => {
    t.uuid('id').primary();
    t.timestamp('occurred_at', { useTz: true }).notNullable();
    t.uuid('actor_id').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.string('actor_email', 254).nullable();
    t.string('action', 96).notNullable();
    t.string('entity_type', 64).nullable();
    t.string('entity_id', 64).nullable();
    t.string('outcome', 16).notNullable();
    t.string('ip_address', 64).nullable();
    t.string('user_agent', 512).nullable();
    t.string('request_id', 64).nullable();
    t.json('metadata').nullable();
    t.index(['occurred_at']);
    t.index(['actor_id', 'occurred_at']);
    t.index(['action', 'occurred_at']);
    t.index(['entity_type', 'entity_id']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('audit_logs');
  await knex.schema.dropTableIfExists('refresh_tokens');
  await knex.schema.dropTableIfExists('user_roles');
  await knex.schema.dropTableIfExists('role_permissions');
  await knex.schema.dropTableIfExists('permissions');
  await knex.schema.dropTableIfExists('roles');
  await knex.schema.dropTableIfExists('users');
}
