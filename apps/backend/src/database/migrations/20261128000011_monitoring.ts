import type { Knex } from 'knex';

/** Phase 11: alert rules per hotel, maintenance windows and alert notifications. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('alert_rules', (t) => {
    /** 'default' for the platform defaults, otherwise the hotel id. */
    t.string('scope', 36).notNullable();
    t.uuid('hotel_id').nullable().references('id').inTable('hotels').onDelete('CASCADE');
    t.string('type', 64).notNullable();
    t.boolean('enabled').notNullable();
    t.string('severity', 16).notNullable();
    t.float('threshold').notNullable();
    t.uuid('updated_by').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('updated_at', { useTz: true }).notNullable();
    t.primary(['scope', 'type']);
  });

  await knex.schema.createTable('maintenance_windows', (t) => {
    t.uuid('id').primary();
    t.uuid('hotel_id').notNullable().references('id').inTable('hotels').onDelete('CASCADE');
    t.timestamp('starts_at', { useTz: true }).notNullable();
    t.timestamp('ends_at', { useTz: true }).notNullable();
    t.string('reason', 300).notNullable().defaultTo('');
    t.uuid('created_by').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.index(['hotel_id', 'ends_at']);
  });

  await knex.schema.createTable('notification_channels', (t) => {
    t.uuid('id').primary();
    t.string('name', 120).notNullable();
    t.string('kind', 16).notNullable();
    t.string('url', 2000).nullable();
    t.string('secret', 128).nullable();
    /** JSON array of addresses for email channels. */
    t.text('emails').notNullable().defaultTo('[]');
    t.string('min_severity', 16).notNullable();
    t.boolean('notify_resolved').notNullable();
    t.boolean('enabled').notNullable();
    t.uuid('created_by').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.timestamp('updated_at', { useTz: true }).notNullable();
  });

  await knex.schema.createTable('notification_channel_hotels', (t) => {
    t.uuid('channel_id').notNullable().references('id').inTable('notification_channels').onDelete('CASCADE');
    t.uuid('hotel_id').notNullable().references('id').inTable('hotels').onDelete('CASCADE');
    t.primary(['channel_id', 'hotel_id']);
  });

  await knex.schema.createTable('notification_deliveries', (t) => {
    t.uuid('id').primary();
    t.uuid('channel_id').notNullable().references('id').inTable('notification_channels').onDelete('CASCADE');
    t.uuid('alert_id').nullable().references('id').inTable('alerts').onDelete('CASCADE');
    t.string('event', 16).notNullable();
    t.string('status', 16).notNullable();
    t.integer('attempts').notNullable();
    t.string('error', 500).nullable();
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.index(['channel_id', 'created_at']);
    t.index(['created_at']);
  });

  await knex.schema.alterTable('alerts', (t) => {
    t.index(['raised_at']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('alerts', (t) => {
    t.dropIndex(['raised_at']);
  });
  await knex.schema.dropTableIfExists('notification_deliveries');
  await knex.schema.dropTableIfExists('notification_channel_hotels');
  await knex.schema.dropTableIfExists('notification_channels');
  await knex.schema.dropTableIfExists('maintenance_windows');
  await knex.schema.dropTableIfExists('alert_rules');
}
