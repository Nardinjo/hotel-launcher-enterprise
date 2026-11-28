import type { Knex } from 'knex';

/** Phase 3: per-hotel guest experience settings shown on TVs. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('hotels', (t) => {
    t.json('guest_languages').nullable();
    t.json('welcome_messages').nullable();
    t.string('check_in_time', 5).notNullable().defaultTo('14:00');
    t.string('check_out_time', 5).notNullable().defaultTo('12:00');
    t.string('wifi_ssid', 64).notNullable().defaultTo('');
    t.string('wifi_password', 128).notNullable().defaultTo('');
    t.string('logo_file', 255).nullable();
    t.string('accent_color', 7).notNullable().defaultTo('#2563EB');
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('hotels', (t) => {
    t.dropColumns('guest_languages', 'welcome_messages', 'check_in_time', 'check_out_time', 'wifi_ssid', 'wifi_password', 'logo_file', 'accent_color');
  });
}
