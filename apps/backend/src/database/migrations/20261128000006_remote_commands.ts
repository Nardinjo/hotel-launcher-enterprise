import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('devices', (t) => {
    t.string('management_mode', 16).nullable();
  });

  /** One admin action: a command sent to one or many TVs. */
  await knex.schema.createTable('command_batches', (t) => {
    t.uuid('id').primary();
    t.string('type', 32).notNullable();
    t.json('payload').notNullable();
    t.string('target_label', 255).notNullable();
    /** Set when every target TV is in one hotel, so hotel-scoped staff can see the batch. */
    t.uuid('hotel_id').nullable().references('id').inTable('hotels').onDelete('CASCADE');
    t.integer('total').notNullable();
    t.uuid('created_by').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.timestamp('expires_at', { useTz: true }).notNullable();
    t.index(['created_at']);
    t.index(['hotel_id', 'created_at']);
  });

  /** The command for one TV, with its delivery state. */
  await knex.schema.createTable('device_commands', (t) => {
    t.uuid('id').primary();
    t.uuid('batch_id').notNullable().references('id').inTable('command_batches').onDelete('CASCADE');
    t.uuid('device_id').notNullable().references('id').inTable('devices').onDelete('CASCADE');
    t.uuid('hotel_id').nullable();
    t.string('type', 32).notNullable();
    t.json('payload').notNullable();
    t.string('status', 16).notNullable();
    t.string('message', 500).nullable();
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.timestamp('sent_at', { useTz: true }).nullable();
    t.timestamp('completed_at', { useTz: true }).nullable();
    t.timestamp('expires_at', { useTz: true }).notNullable();
    t.index(['device_id', 'status']);
    t.index(['device_id', 'created_at']);
    t.index(['batch_id', 'status']);
    t.index(['status', 'expires_at']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('device_commands');
  await knex.schema.dropTableIfExists('command_batches');
  await knex.schema.alterTable('devices', (t) => {
    t.dropColumn('management_mode');
  });
}
