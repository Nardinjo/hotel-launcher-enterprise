import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  /** Heartbeat metrics downsampled to one row per device per 5 minutes, for health charts. */
  await knex.schema.createTable('device_metric_samples', (t) => {
    t.bigIncrements('id').primary();
    t.uuid('device_id').notNullable().references('id').inTable('devices').onDelete('CASCADE');
    t.timestamp('taken_at', { useTz: true }).notNullable();
    t.float('cpu_percent').nullable();
    t.float('memory_used_percent').nullable();
    t.float('storage_used_percent').nullable();
    t.float('temperature_c').nullable();
    t.integer('wifi_rssi').nullable();
    t.unique(['device_id', 'taken_at']);
    t.index(['taken_at']);
  });

  /** Connection history: enrolment, online, offline and replacement. */
  await knex.schema.createTable('device_events', (t) => {
    t.bigIncrements('id').primary();
    t.uuid('device_id').notNullable().references('id').inTable('devices').onDelete('CASCADE');
    t.string('type', 32).notNullable();
    t.timestamp('occurred_at', { useTz: true }).notNullable();
    t.json('details').nullable();
    t.index(['device_id', 'occurred_at']);
    t.index(['occurred_at']);
  });

  await knex.schema.createTable('device_tags', (t) => {
    t.uuid('device_id').notNullable().references('id').inTable('devices').onDelete('CASCADE');
    t.string('tag', 40).notNullable();
    t.primary(['device_id', 'tag']);
    t.index(['tag']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('device_tags');
  await knex.schema.dropTableIfExists('device_events');
  await knex.schema.dropTableIfExists('device_metric_samples');
}
