import type { Knex } from 'knex';

/** Phase 14: guest messages and emergency broadcasts, their per-TV delivery, and templates. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('guest_messages', (t) => {
    t.uuid('id').primary();
    t.uuid('hotel_id').notNullable().references('id').inTable('hotels').onDelete('CASCADE');
    t.string('kind', 16).notNullable();
    t.string('title', 80).notNullable();
    t.text('body').notNullable();
    /** JSON object: language code → { title, body }. */
    t.text('translations').notNullable();
    t.string('audience', 16).notNullable();
    /** JSON arrays of the rooms or floors the message named. */
    t.text('room_ids').notNullable();
    t.text('floors').notNullable();
    t.string('audience_label', 255).notNullable();
    /** scheduled, sent or withdrawn; "expired" is derived from expires_at. */
    t.string('status', 16).notNullable();
    t.timestamp('send_at', { useTz: true }).nullable();
    t.timestamp('sent_at', { useTz: true }).nullable();
    t.timestamp('expires_at', { useTz: true }).notNullable();
    t.integer('rooms_without_tv').notNullable().defaultTo(0);
    t.timestamp('withdrawn_at', { useTz: true }).nullable();
    t.uuid('withdrawn_by').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.uuid('created_by').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.index(['hotel_id', 'created_at']);
    t.index(['status', 'send_at']);
  });

  await knex.schema.createTable('message_recipients', (t) => {
    t.uuid('message_id').notNullable().references('id').inTable('guest_messages').onDelete('CASCADE');
    t.uuid('device_id').notNullable().references('id').inTable('devices').onDelete('CASCADE');
    t.uuid('room_id').nullable().references('id').inTable('rooms').onDelete('SET NULL');
    /** Kept as sent, so the history reads the same after rooms change. */
    t.string('room_number', 32).nullable();
    /** The stay of the guest it was sent to; the TV stops showing it when that stay ends. */
    t.uuid('stay_id').nullable().references('id').inTable('room_stays').onDelete('SET NULL');
    t.string('guest_name', 120).nullable();
    t.timestamp('delivered_at', { useTz: true }).nullable();
    t.timestamp('read_at', { useTz: true }).nullable();
    t.primary(['message_id', 'device_id']);
    t.index(['device_id']);
  });

  await knex.schema.createTable('message_templates', (t) => {
    t.uuid('id').primary();
    t.string('name', 120).notNullable().unique();
    t.string('kind', 16).notNullable();
    t.string('title', 80).notNullable();
    t.text('body').notNullable();
    t.text('translations').notNullable();
    t.uuid('updated_by').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.timestamp('updated_at', { useTz: true }).notNullable();
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('message_templates');
  await knex.schema.dropTableIfExists('message_recipients');
  await knex.schema.dropTableIfExists('guest_messages');
}
