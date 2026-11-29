import type { Knex } from 'knex';

/** Phase 10: launcher builds, OTA campaigns and each TV's progress in them. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('devices', (t) => {
    t.integer('launcher_version_code').nullable();
  });

  await knex.schema.createTable('launcher_builds', (t) => {
    t.uuid('id').primary();
    t.integer('version_code').notNullable().unique();
    t.string('version_name', 100).notNullable().defaultTo('');
    t.integer('min_sdk').nullable();
    t.integer('target_sdk').nullable();
    t.bigInteger('size_bytes').notNullable();
    t.string('sha256', 64).notNullable();
    t.string('notes', 500).notNullable().defaultTo('');
    t.uuid('uploaded_by').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('uploaded_at', { useTz: true }).notNullable();
  });

  await knex.schema.createTable('ota_campaigns', (t) => {
    t.uuid('id').primary();
    t.string('name', 120).notNullable();
    // RESTRICT: a build that campaigns use cannot be deleted; the service answers 409 first.
    t.uuid('build_id').notNullable().references('id').inTable('launcher_builds').onDelete('RESTRICT');
    t.string('status', 16).notNullable();
    /** JSON array of tags; empty for every TV of the hotels. */
    t.text('tags').notNullable().defaultTo('[]');
    t.integer('rollout_percent').notNullable();
    t.string('window_start', 5).notNullable();
    t.string('window_end', 5).notNullable();
    t.integer('pause_after_failures').notNullable().defaultTo(0);
    t.uuid('created_by').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.timestamp('updated_at', { useTz: true }).notNullable();
    t.timestamp('started_at', { useTz: true }).nullable();
    t.timestamp('completed_at', { useTz: true }).nullable();
    t.index(['status']);
  });

  await knex.schema.createTable('ota_campaign_hotels', (t) => {
    t.uuid('campaign_id').notNullable().references('id').inTable('ota_campaigns').onDelete('CASCADE');
    t.uuid('hotel_id').notNullable().references('id').inTable('hotels').onDelete('CASCADE');
    t.primary(['campaign_id', 'hotel_id']);
    t.index(['hotel_id']);
  });

  /** What each TV last reported for a campaign. "updated" is also inferred from its launcher version. */
  await knex.schema.createTable('ota_device_states', (t) => {
    t.uuid('campaign_id').notNullable().references('id').inTable('ota_campaigns').onDelete('CASCADE');
    t.uuid('device_id').notNullable().references('id').inTable('devices').onDelete('CASCADE');
    t.string('state', 32).notNullable();
    t.string('error', 500).nullable();
    t.timestamp('updated_at', { useTz: true }).notNullable();
    t.primary(['campaign_id', 'device_id']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('ota_device_states');
  await knex.schema.dropTable('ota_campaign_hotels');
  await knex.schema.dropTable('ota_campaigns');
  await knex.schema.dropTable('launcher_builds');
  await knex.schema.alterTable('devices', (t) => {
    t.dropColumn('launcher_version_code');
  });
}
