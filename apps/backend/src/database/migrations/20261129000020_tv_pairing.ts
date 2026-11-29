import type { Knex } from 'knex';

/**
 * TVs that announced themselves and wait for an admin to add them to a hotel. They have no access
 * to anything until then. Once added, `claimed_device_id` points at the TV, which keeps using the
 * secret it got when it announced itself.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('pending_devices', (t) => {
    t.uuid('id').primary();
    t.string('secret_hash', 64).notNullable().unique();
    t.string('pairing_code', 16).notNullable();
    t.string('hardware_id', 128).notNullable();
    t.string('serial', 128).notNullable().defaultTo('');
    t.string('mac_address', 32).notNullable().defaultTo('');
    t.string('manufacturer', 80).notNullable().defaultTo('');
    t.string('model', 120).notNullable().defaultTo('');
    t.string('android_version', 32).notNullable().defaultTo('');
    t.integer('sdk_int').notNullable().defaultTo(0);
    t.string('launcher_version', 32).notNullable().defaultTo('');
    t.integer('launcher_version_code').nullable();
    t.string('ip_address', 64).notNullable().defaultTo('');
    t.uuid('claimed_device_id').nullable().references('id').inTable('devices').onDelete('CASCADE');
    t.timestamp('claimed_at', { useTz: true }).nullable();
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.timestamp('last_seen_at', { useTz: true }).notNullable();
    t.index(['hardware_id']);
    t.index(['claimed_device_id']);
    t.index(['last_seen_at']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('pending_devices');
}
