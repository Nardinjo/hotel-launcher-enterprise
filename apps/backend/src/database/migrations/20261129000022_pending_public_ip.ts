import type { Knex } from 'knex';

/**
 * The internet address a waiting TV reaches the server from. Staff whose browser comes from the same
 * address are on the same hotel network, so the web admin can show them "TVs on my network".
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('pending_devices', (t) => {
    t.string('public_ip', 64).notNullable().defaultTo('');
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('pending_devices', (t) => {
    t.dropColumn('public_ip');
  });
}
