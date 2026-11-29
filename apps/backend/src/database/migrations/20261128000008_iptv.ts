import type { Knex } from 'knex';

/** Phase 8: channel lineups, channels and the programme guide, assigned to hotels. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('channel_lineups', (t) => {
    t.uuid('id').primary();
    t.string('name', 120).notNullable().unique();
    t.string('description', 500).notNullable().defaultTo('');
    /** Bumped on every change to the lineup or its channels; TVs compare it to reload. */
    t.integer('version').notNullable().defaultTo(1);
    t.uuid('updated_by').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.timestamp('updated_at', { useTz: true }).notNullable();
  });

  await knex.schema.createTable('channels', (t) => {
    t.uuid('id').primary();
    t.uuid('lineup_id').notNullable().references('id').inTable('channel_lineups').onDelete('CASCADE');
    t.integer('number').notNullable();
    t.string('name', 120).notNullable();
    t.string('stream_url', 2048).notNullable();
    t.string('logo_url', 2048).nullable();
    t.string('category', 64).notNullable().defaultTo('');
    t.string('language', 8).nullable();
    t.string('epg_id', 255).nullable();
    t.boolean('enabled').notNullable().defaultTo(true);
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.timestamp('updated_at', { useTz: true }).notNullable();
    t.unique(['lineup_id', 'number']);
    t.index(['lineup_id', 'epg_id']);
  });

  /** Guide entries per lineup, keyed by the XMLTV channel id so they survive channel edits. */
  await knex.schema.createTable('epg_programmes', (t) => {
    t.bigIncrements('id').primary();
    t.uuid('lineup_id').notNullable().references('id').inTable('channel_lineups').onDelete('CASCADE');
    t.string('epg_id', 255).notNullable();
    t.timestamp('start_at', { useTz: true }).notNullable();
    t.timestamp('end_at', { useTz: true }).notNullable();
    t.string('title', 255).notNullable();
    t.text('description').notNullable().defaultTo('');
    t.string('category', 120).notNullable().defaultTo('');
    t.index(['lineup_id', 'epg_id', 'start_at']);
    t.index(['end_at']);
  });

  await knex.schema.createTable('epg_imports', (t) => {
    t.uuid('lineup_id').primary().references('id').inTable('channel_lineups').onDelete('CASCADE');
    t.string('source_name', 255).notNullable();
    t.integer('programmes').notNullable();
    t.timestamp('imported_at', { useTz: true }).notNullable();
  });

  await knex.schema.alterTable('hotels', (t) => {
    t.uuid('lineup_id').nullable().references('id').inTable('channel_lineups').onDelete('SET NULL');
    t.index(['lineup_id']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('hotels', (t) => {
    t.dropIndex(['lineup_id']);
    t.dropForeign(['lineup_id']);
    t.dropColumn('lineup_id');
  });
  await knex.schema.dropTable('epg_imports');
  await knex.schema.dropTable('epg_programmes');
  await knex.schema.dropTable('channels');
  await knex.schema.dropTable('channel_lineups');
}
