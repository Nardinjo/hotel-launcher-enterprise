import type { Knex } from 'knex';

/** Phase 13: media library, playlists and signage / screensaver schedules. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('media_assets', (t) => {
    t.uuid('id').primary();
    t.string('name', 200).notNullable();
    t.string('kind', 16).notNullable();
    t.string('mime_type', 64).notNullable();
    t.string('file', 128).notNullable();
    t.string('thumbnail_file', 128).nullable();
    t.integer('width').nullable();
    t.integer('height').nullable();
    t.decimal('duration_seconds', 10, 1).nullable();
    t.bigInteger('size_bytes').notNullable();
    t.string('sha256', 64).notNullable();
    t.uuid('uploaded_by').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.index(['created_at']);
  });

  await knex.schema.createTable('playlists', (t) => {
    t.uuid('id').primary();
    t.string('name', 120).notNullable().unique();
    t.uuid('updated_by').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.timestamp('updated_at', { useTz: true }).notNullable();
  });

  await knex.schema.createTable('playlist_items', (t) => {
    t.uuid('playlist_id').notNullable().references('id').inTable('playlists').onDelete('CASCADE');
    t.integer('position').notNullable();
    // An asset in use cannot be deleted; the service explains which playlists use it.
    t.uuid('asset_id').notNullable().references('id').inTable('media_assets').onDelete('RESTRICT');
    t.integer('duration_seconds').notNullable();
    t.primary(['playlist_id', 'position']);
    t.index(['asset_id']);
  });

  await knex.schema.createTable('media_schedules', (t) => {
    t.uuid('id').primary();
    t.string('name', 120).notNullable();
    t.uuid('hotel_id').notNullable().references('id').inTable('hotels').onDelete('CASCADE');
    t.uuid('playlist_id').notNullable().references('id').inTable('playlists').onDelete('RESTRICT');
    t.string('placement', 16).notNullable();
    /** JSON array of device tags; empty for every TV of the hotel. */
    t.text('tags').notNullable();
    t.string('start_date', 10).nullable();
    t.string('end_date', 10).nullable();
    /** JSON array of weekdays, 0 = Sunday. */
    t.text('days_of_week').notNullable();
    t.string('start_time', 5).notNullable();
    t.string('end_time', 5).notNullable();
    t.integer('idle_minutes').notNullable();
    t.integer('priority').notNullable().defaultTo(0);
    t.boolean('enabled').notNullable().defaultTo(true);
    t.uuid('updated_by').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.timestamp('updated_at', { useTz: true }).notNullable();
    t.index(['hotel_id']);
    t.index(['playlist_id']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('media_schedules');
  await knex.schema.dropTableIfExists('playlist_items');
  await knex.schema.dropTableIfExists('playlists');
  await knex.schema.dropTableIfExists('media_assets');
}
