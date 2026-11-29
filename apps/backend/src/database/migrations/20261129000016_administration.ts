import type { Knex } from 'knex';

/** Phase 16: system settings, API keys and the list of database backups. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('system_settings', (t) => {
    t.string('key', 64).primary();
    /** JSON-encoded value. Keys without a row use the built-in default. */
    t.text('value').notNullable();
    t.timestamp('updated_at', { useTz: true }).notNullable();
    t.uuid('updated_by').nullable().references('id').inTable('users').onDelete('SET NULL');
  });

  await knex.schema.createTable('api_keys', (t) => {
    t.uuid('id').primary();
    t.string('name', 80).notNullable();
    /** The visible start of the key (hle_ + 8 characters), unique, used to find the row. */
    t.string('prefix', 16).notNullable().unique();
    /** SHA-256 of the whole key; the key itself is never stored. */
    t.string('secret_hash', 64).notNullable();
    /** JSON array of permission keys. */
    t.text('permissions').notNullable();
    t.boolean('all_hotels').notNullable().defaultTo(false);
    /** A key acts for the user who made it and can never do more than they can now. */
    t.uuid('created_by').notNullable().references('id').inTable('users').onDelete('CASCADE');
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.timestamp('expires_at', { useTz: true }).nullable();
    t.timestamp('last_used_at', { useTz: true }).nullable();
    t.string('last_used_ip', 64).nullable();
    t.timestamp('revoked_at', { useTz: true }).nullable();
    t.uuid('revoked_by').nullable().references('id').inTable('users').onDelete('SET NULL');
  });

  await knex.schema.createTable('api_key_hotels', (t) => {
    t.uuid('api_key_id').notNullable().references('id').inTable('api_keys').onDelete('CASCADE');
    t.uuid('hotel_id').notNullable().references('id').inTable('hotels').onDelete('CASCADE');
    t.primary(['api_key_id', 'hotel_id']);
  });

  /** Not part of backups themselves, so restoring one never loses track of the others. */
  await knex.schema.createTable('backups', (t) => {
    t.uuid('id').primary();
    t.string('file_name', 200).notNullable().unique();
    t.string('kind', 16).notNullable();
    t.string('note', 200).notNullable().defaultTo('');
    t.bigInteger('size_bytes').notNullable();
    t.integer('tables').notNullable();
    t.bigInteger('rows').notNullable();
    t.string('database_client', 16).notNullable();
    t.string('schema_version', 120).notNullable();
    t.string('created_by_email', 254).nullable();
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.index(['created_at']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('backups');
  await knex.schema.dropTableIfExists('api_key_hotels');
  await knex.schema.dropTableIfExists('api_keys');
  await knex.schema.dropTableIfExists('system_settings');
}
