import type { Knex } from 'knex';

/** Phase 9: app catalog, uploaded releases, per-hotel rollouts and what each TV has installed. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('apps', (t) => {
    t.uuid('id').primary();
    t.string('package_name', 255).notNullable().unique();
    t.string('label', 120).notNullable();
    t.string('description', 500).notNullable().defaultTo('');
    t.string('category', 32).notNullable().defaultTo('other');
    t.string('icon_file', 100).nullable();
    t.uuid('updated_by').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.timestamp('updated_at', { useTz: true }).notNullable();
  });

  await knex.schema.createTable('app_releases', (t) => {
    t.uuid('id').primary();
    t.uuid('app_id').notNullable().references('id').inTable('apps').onDelete('CASCADE');
    t.integer('version_code').notNullable();
    t.string('version_name', 100).notNullable().defaultTo('');
    t.integer('min_sdk').nullable();
    t.integer('target_sdk').nullable();
    t.bigInteger('size_bytes').notNullable();
    t.string('sha256', 64).notNullable();
    t.string('notes', 500).notNullable().defaultTo('');
    t.uuid('uploaded_by').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('uploaded_at', { useTz: true }).notNullable();
    t.unique(['app_id', 'version_code']);
  });

  /** An app in a hotel: which release its TVs install (none: only shown where installed) and whether it is on the home screen. */
  await knex.schema.createTable('hotel_apps', (t) => {
    t.uuid('hotel_id').notNullable().references('id').inTable('hotels').onDelete('CASCADE');
    t.uuid('app_id').notNullable().references('id').inTable('apps').onDelete('CASCADE');
    // RESTRICT: a release in use cannot be deleted; the service explains this with a 409 first.
    t.uuid('release_id').nullable().references('id').inTable('app_releases').onDelete('RESTRICT');
    t.boolean('show_on_home').notNullable().defaultTo(true);
    t.integer('position').notNullable().defaultTo(0);
    t.primary(['hotel_id', 'app_id']);
    t.index(['app_id']);
  });

  await knex.schema.createTable('device_apps', (t) => {
    t.uuid('device_id').notNullable().references('id').inTable('devices').onDelete('CASCADE');
    t.string('package_name', 255).notNullable();
    t.integer('version_code').nullable();
    t.string('version_name', 100).nullable();
    t.string('state', 32).notNullable();
    t.string('error', 500).nullable();
    t.timestamp('reported_at', { useTz: true }).notNullable();
    t.primary(['device_id', 'package_name']);
    t.index(['package_name']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('device_apps');
  await knex.schema.dropTable('hotel_apps');
  await knex.schema.dropTable('app_releases');
  await knex.schema.dropTable('apps');
}
