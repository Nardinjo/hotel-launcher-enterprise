import type { Knex } from 'knex';

/** Phase 4: guest stays. A room has at most one open stay (checked_out_at IS NULL). */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('room_stays', (t) => {
    t.uuid('id').primary();
    t.uuid('hotel_id').notNullable().references('id').inTable('hotels').onDelete('CASCADE');
    t.uuid('room_id').notNullable().references('id').inTable('rooms').onDelete('CASCADE');
    t.string('guest_name', 120).notNullable();
    t.string('language', 8).nullable();
    t.string('arrival_date', 10).notNullable();
    t.string('departure_date', 10).nullable();
    t.text('notes').notNullable().defaultTo('');
    t.timestamp('checked_in_at', { useTz: true }).notNullable();
    t.uuid('checked_in_by').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('checked_out_at', { useTz: true }).nullable();
    t.uuid('checked_out_by').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.index(['room_id', 'checked_in_at']);
    t.index(['hotel_id', 'checked_out_at']);
  });
  // Partial unique index: same syntax on PostgreSQL and SQLite.
  await knex.raw('CREATE UNIQUE INDEX room_stays_one_open_per_room ON room_stays (room_id) WHERE checked_out_at IS NULL');
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('room_stays');
}
