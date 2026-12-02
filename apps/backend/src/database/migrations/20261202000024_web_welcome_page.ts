import type { Knex } from 'knex';

/**
 * Web welcome page for Samsung and LG hotel TVs: a secret key per hotel makes its address
 * (`/tv/<key>`). Null until staff create the link; renewing it stops the old address.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('hotels', (t) => {
    t.string('web_page_key', 64).nullable().unique();
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('hotels', (t) => {
    t.dropUnique(['web_page_key']);
    t.dropColumn('web_page_key');
  });
}
