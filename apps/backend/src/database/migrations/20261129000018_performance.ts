import type { Knex } from 'knex';

/**
 * Phase 18: a durable background job queue, and indexes for foreign keys that had none (deleting a
 * room, alert, hotel, app release or launcher build scanned the referencing table) and for the
 * lookups the query plan review found scanning.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('background_jobs', (t) => {
    t.uuid('id').primary();
    t.string('type', 64).notNullable();
    t.text('payload').notNullable();
    /** queued, running, succeeded or failed. */
    t.string('status', 16).notNullable();
    t.integer('attempts').notNullable().defaultTo(0);
    t.integer('max_attempts').notNullable();
    /** When the job may run next: now for new jobs, later for retries and scheduled work. */
    t.timestamp('run_at', { useTz: true }).notNullable();
    t.timestamp('locked_at', { useTz: true }).nullable();
    /** Server instance that runs it, for logs. */
    t.string('locked_by', 64).nullable();
    t.string('last_error', 1000).nullable();
    /** Scheduled work is queued once per period across all server instances. */
    t.string('unique_key', 160).nullable().unique();
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.timestamp('updated_at', { useTz: true }).notNullable();
    t.timestamp('finished_at', { useTz: true }).nullable();
    t.index(['status', 'run_at']);
    t.index(['type', 'created_at']);
    t.index(['finished_at']);
  });

  await knex.schema.alterTable('usage_events', (t) => t.index(['room_id']));
  await knex.schema.alterTable('message_recipients', (t) => {
    t.index(['room_id']);
    t.index(['stay_id']);
  });
  await knex.schema.alterTable('notification_deliveries', (t) => t.index(['alert_id']));
  await knex.schema.alterTable('ota_device_states', (t) => t.index(['device_id']));
  await knex.schema.alterTable('ota_campaigns', (t) => t.index(['build_id']));
  await knex.schema.alterTable('hotel_apps', (t) => t.index(['release_id']));
  await knex.schema.alterTable('alert_rules', (t) => t.index(['hotel_id']));
  await knex.schema.alterTable('notification_channel_hotels', (t) => t.index(['hotel_id']));
  await knex.schema.alterTable('api_key_hotels', (t) => t.index(['hotel_id']));
  await knex.schema.alterTable('assist_sessions', (t) => t.index(['hotel_id']));
  await knex.schema.alterTable('role_permissions', (t) => t.index(['permission_key']));
  // Identical uploads share files: deleting an asset checks whether another still uses its file.
  await knex.schema.alterTable('media_assets', (t) => {
    t.index(['file']);
    t.index(['thumbnail_file']);
  });
  // OTA overview counts TVs per launcher version.
  await knex.schema.alterTable('devices', (t) => t.index(['launcher_version_code']));
  // Unresolved alerts of a type (monitoring runs this every 30 seconds).
  await knex.schema.alterTable('alerts', (t) => t.index(['status', 'type']));
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('alerts', (t) => t.dropIndex(['status', 'type']));
  await knex.schema.alterTable('devices', (t) => t.dropIndex(['launcher_version_code']));
  await knex.schema.alterTable('media_assets', (t) => {
    t.dropIndex(['file']);
    t.dropIndex(['thumbnail_file']);
  });
  await knex.schema.alterTable('role_permissions', (t) => t.dropIndex(['permission_key']));
  await knex.schema.alterTable('assist_sessions', (t) => t.dropIndex(['hotel_id']));
  await knex.schema.alterTable('api_key_hotels', (t) => t.dropIndex(['hotel_id']));
  await knex.schema.alterTable('notification_channel_hotels', (t) => t.dropIndex(['hotel_id']));
  await knex.schema.alterTable('alert_rules', (t) => t.dropIndex(['hotel_id']));
  await knex.schema.alterTable('hotel_apps', (t) => t.dropIndex(['release_id']));
  await knex.schema.alterTable('ota_campaigns', (t) => t.dropIndex(['build_id']));
  await knex.schema.alterTable('ota_device_states', (t) => t.dropIndex(['device_id']));
  await knex.schema.alterTable('notification_deliveries', (t) => t.dropIndex(['alert_id']));
  await knex.schema.alterTable('message_recipients', (t) => {
    t.dropIndex(['room_id']);
    t.dropIndex(['stay_id']);
  });
  await knex.schema.alterTable('usage_events', (t) => t.dropIndex(['room_id']));
  await knex.schema.dropTable('background_jobs');
}
