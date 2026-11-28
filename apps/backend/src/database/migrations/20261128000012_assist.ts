import type { Knex } from 'knex';

/** Phase 12: remote assistance sessions. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('assist_sessions', (t) => {
    t.uuid('id').primary();
    t.uuid('device_id').notNullable().references('id').inTable('devices').onDelete('CASCADE');
    t.uuid('hotel_id').nullable().references('id').inTable('hotels').onDelete('SET NULL');
    t.uuid('started_by').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.string('status', 24).notNullable();
    t.string('consent', 16).notNullable();
    t.timestamp('started_at', { useTz: true }).notNullable();
    t.timestamp('ended_at', { useTz: true }).nullable();
    t.string('end_reason', 32).nullable();
    t.integer('key_count').notNullable().defaultTo(0);
    /** JSON AssistCapabilities, as the TV last reported. */
    t.text('capabilities').nullable();
    t.text('logs').nullable();
    t.timestamp('logs_collected_at', { useTz: true }).nullable();
    t.index(['device_id', 'status']);
    t.index(['status']);
    t.index(['started_at']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('assist_sessions');
}
