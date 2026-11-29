import type { Knex } from 'knex';

/** Welcome screen: per-hotel settings for the TV's power-on screen, and the media files they use. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('welcome_screens', (t) => {
    t.uuid('hotel_id').primary().references('id').inTable('hotels').onDelete('CASCADE');
    /** WelcomeScreenSettings. */
    t.json('settings').notNullable();
    t.uuid('updated_by').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('updated_at', { useTz: true }).notNullable();
  });

  /** Library files a welcome screen uses, so they cannot be deleted while in use. */
  await knex.schema.createTable('welcome_screen_assets', (t) => {
    t.uuid('hotel_id').notNullable().references('hotel_id').inTable('welcome_screens').onDelete('CASCADE');
    t.uuid('asset_id').notNullable().references('id').inTable('media_assets').onDelete('RESTRICT');
    t.primary(['hotel_id', 'asset_id']);
    t.index(['asset_id']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('welcome_screen_assets');
  await knex.schema.dropTable('welcome_screens');
}
