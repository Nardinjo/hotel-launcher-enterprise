import type { Knex } from 'knex';

/**
 * Launcher updates for one TV: staff pick a build on a TV's page and it installs right away. Such a
 * campaign reaches only that TV; it goes when the TV is removed.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('ota_campaigns', (t) => {
    t.uuid('device_id').nullable().references('id').inTable('devices').onDelete('CASCADE');
    t.index(['device_id']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('ota_campaigns', (t) => {
    t.dropIndex(['device_id']);
    t.dropForeign(['device_id']);
    t.dropColumn('device_id');
  });
}
