import type { Knex } from 'knex';

/** Phase 7: brand themes with drafts and published versions, assigned to hotels. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('themes', (t) => {
    t.uuid('id').primary();
    t.string('name', 120).notNullable();
    t.string('description', 500).notNullable().defaultTo('');
    /** ThemeSettings being edited; TVs never see it until it is published. */
    t.json('draft').notNullable();
    t.integer('published_version').nullable();
    t.timestamp('published_at', { useTz: true }).nullable();
    t.uuid('updated_by').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.timestamp('updated_at', { useTz: true }).notNullable();
    t.unique(['name']);
  });

  /** Every published state of a theme, kept so a publish can be rolled back. */
  await knex.schema.createTable('theme_versions', (t) => {
    t.uuid('id').primary();
    t.uuid('theme_id').notNullable().references('id').inTable('themes').onDelete('CASCADE');
    t.integer('version').notNullable();
    t.json('settings').notNullable();
    t.string('note', 500).notNullable().defaultTo('');
    t.integer('restored_from').nullable();
    t.uuid('published_by').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('published_at', { useTz: true }).notNullable();
    t.unique(['theme_id', 'version']);
  });

  await knex.schema.alterTable('hotels', (t) => {
    t.uuid('theme_id').nullable().references('id').inTable('themes').onDelete('SET NULL');
    t.index(['theme_id']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('hotels', (t) => {
    t.dropIndex(['theme_id']);
    t.dropForeign(['theme_id']);
    t.dropColumn('theme_id');
  });
  await knex.schema.dropTable('theme_versions');
  await knex.schema.dropTable('themes');
}
