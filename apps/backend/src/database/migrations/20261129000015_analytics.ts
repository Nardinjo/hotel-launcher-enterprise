import type { Knex } from 'knex';

/**
 * Phase 15: what guests watch and open on the TVs. A viewing session is stored in one row per
 * hour of the hotel's clock it covers, so reports by day and hour are plain GROUP BYs on both
 * databases.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('usage_events', (t) => {
    t.bigIncrements('id').primary();
    t.uuid('device_id').notNullable().references('id').inTable('devices').onDelete('CASCADE');
    /** The TV's own event id, plus "#n" for the n-th hour of a longer session. */
    t.string('event_id', 80).notNullable();
    t.uuid('hotel_id').notNullable().references('id').inTable('hotels').onDelete('CASCADE');
    t.uuid('room_id').nullable().references('id').inTable('rooms').onDelete('SET NULL');
    t.string('kind', 16).notNullable();
    t.string('subject', 200).notNullable();
    t.string('label', 200).notNullable();
    t.timestamp('started_at', { useTz: true }).notNullable();
    t.integer('seconds').notNullable();
    /** YYYY-MM-DD and 0–23 on the hotel's clock. */
    t.string('local_date', 10).notNullable();
    t.integer('local_hour').notNullable();
    t.timestamp('received_at', { useTz: true }).notNullable();
    t.unique(['device_id', 'event_id']);
    t.index(['hotel_id', 'local_date', 'kind']);
    t.index(['started_at']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('usage_events');
}
