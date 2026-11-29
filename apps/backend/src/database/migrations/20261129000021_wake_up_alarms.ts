import type { Knex } from 'knex';

/**
 * Wake-up alarms: one per room, set by the guest on the TV or by staff in the web admin. Every TV in
 * the room rings at `time` (hotel-local) on `next_date`; daily alarms then move to the next day.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('wake_up_alarms', (t) => {
    t.uuid('id').primary();
    t.uuid('hotel_id').notNullable().references('id').inTable('hotels').onDelete('CASCADE');
    t.uuid('room_id').notNullable().unique().references('id').inTable('rooms').onDelete('CASCADE');
    t.string('time', 5).notNullable();
    t.string('next_date', 10).notNullable();
    t.boolean('repeat_daily').notNullable().defaultTo(false);
    t.string('set_by', 8).notNullable();
    t.uuid('set_by_user').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('last_rang_at', { useTz: true }).nullable();
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.timestamp('updated_at', { useTz: true }).notNullable();
    t.index(['hotel_id']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('wake_up_alarms');
}
