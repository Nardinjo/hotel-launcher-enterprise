import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('hotels', (t) => {
    t.uuid('id').primary();
    t.string('code', 32).notNullable().unique();
    t.string('name', 160).notNullable();
    t.string('timezone', 64).notNullable().defaultTo('UTC');
    t.string('address_line', 255).notNullable().defaultTo('');
    t.string('city', 120).notNullable().defaultTo('');
    t.string('country', 2).nullable();
    t.string('phone', 40).notNullable().defaultTo('');
    t.string('email', 254).notNullable().defaultTo('');
    t.string('default_language', 8).notNullable().defaultTo('en');
    t.string('status', 16).notNullable().defaultTo('active');
    t.text('notes').notNullable().defaultTo('');
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.timestamp('updated_at', { useTz: true }).notNullable();
    t.index(['status']);
  });

  /** Hotel scoping: users with all_hotels=false only see hotels listed in user_hotels. */
  await knex.schema.alterTable('users', (t) => {
    t.boolean('all_hotels').notNullable().defaultTo(true);
  });
  await knex.schema.createTable('user_hotels', (t) => {
    t.uuid('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    t.uuid('hotel_id').notNullable().references('id').inTable('hotels').onDelete('CASCADE');
    t.primary(['user_id', 'hotel_id']);
    t.index(['hotel_id']);
  });

  await knex.schema.createTable('rooms', (t) => {
    t.uuid('id').primary();
    t.uuid('hotel_id').notNullable().references('id').inTable('hotels').onDelete('CASCADE');
    t.string('number', 32).notNullable();
    t.string('floor', 16).notNullable().defaultTo('');
    t.string('room_type', 64).notNullable().defaultTo('');
    t.string('status', 24).notNullable().defaultTo('available');
    t.boolean('occupied').notNullable().defaultTo(false);
    t.text('notes').notNullable().defaultTo('');
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.timestamp('updated_at', { useTz: true }).notNullable();
    t.unique(['hotel_id', 'number']);
    t.index(['hotel_id', 'status']);
  });

  /** Single-use or limited-use codes installers type on a TV to enrol it into a hotel. */
  await knex.schema.createTable('enrollment_tokens', (t) => {
    t.uuid('id').primary();
    t.uuid('hotel_id').notNullable().references('id').inTable('hotels').onDelete('CASCADE');
    t.string('token_hash', 64).notNullable().unique();
    t.string('label', 120).notNullable().defaultTo('');
    t.integer('max_uses').notNullable();
    t.integer('use_count').notNullable().defaultTo(0);
    t.timestamp('expires_at', { useTz: true }).notNullable();
    t.timestamp('revoked_at', { useTz: true }).nullable();
    t.uuid('created_by').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.index(['hotel_id']);
  });

  await knex.schema.createTable('devices', (t) => {
    t.uuid('id').primary();
    t.uuid('hotel_id').nullable().references('id').inTable('hotels').onDelete('SET NULL');
    t.uuid('room_id').nullable().references('id').inTable('rooms').onDelete('SET NULL');
    t.string('name', 120).notNullable().defaultTo('');
    t.string('hardware_id', 128).notNullable().unique();
    t.string('secret_hash', 64).notNullable();
    t.string('serial', 128).notNullable().defaultTo('');
    t.string('mac_address', 32).notNullable().defaultTo('');
    t.string('manufacturer', 80).notNullable().defaultTo('');
    t.string('model', 120).notNullable().defaultTo('');
    t.string('android_version', 32).notNullable().defaultTo('');
    t.integer('sdk_int').notNullable().defaultTo(0);
    t.string('launcher_version', 32).notNullable().defaultTo('');
    t.string('ip_address', 64).notNullable().defaultTo('');
    t.string('status', 16).notNullable().defaultTo('offline');
    t.json('metrics').nullable();
    t.timestamp('last_seen_at', { useTz: true }).nullable();
    t.timestamp('registered_at', { useTz: true }).notNullable();
    t.timestamp('updated_at', { useTz: true }).notNullable();
    t.index(['hotel_id', 'status']);
    t.index(['room_id']);
    t.index(['last_seen_at']);
  });

  /** Fleet status sampled every few minutes per hotel, for trend charts. */
  await knex.schema.createTable('fleet_snapshots', (t) => {
    t.bigIncrements('id').primary();
    t.timestamp('taken_at', { useTz: true }).notNullable();
    t.uuid('hotel_id').nullable().references('id').inTable('hotels').onDelete('CASCADE');
    t.integer('online').notNullable();
    t.integer('offline').notNullable();
    t.integer('warning').notNullable();
    t.index(['taken_at']);
    t.index(['hotel_id', 'taken_at']);
  });

  await knex.schema.createTable('alerts', (t) => {
    t.uuid('id').primary();
    t.uuid('hotel_id').nullable().references('id').inTable('hotels').onDelete('CASCADE');
    t.uuid('device_id').nullable().references('id').inTable('devices').onDelete('CASCADE');
    t.string('type', 64).notNullable();
    t.string('severity', 16).notNullable();
    t.string('message', 500).notNullable();
    t.string('status', 16).notNullable().defaultTo('open');
    t.json('details').nullable();
    t.timestamp('raised_at', { useTz: true }).notNullable();
    t.timestamp('acknowledged_at', { useTz: true }).nullable();
    t.uuid('acknowledged_by').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('resolved_at', { useTz: true }).nullable();
    t.index(['status', 'raised_at']);
    t.index(['device_id', 'type', 'status']);
    t.index(['hotel_id', 'status']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('alerts');
  await knex.schema.dropTableIfExists('fleet_snapshots');
  await knex.schema.dropTableIfExists('devices');
  await knex.schema.dropTableIfExists('enrollment_tokens');
  await knex.schema.dropTableIfExists('rooms');
  await knex.schema.dropTableIfExists('user_hotels');
  await knex.schema.alterTable('users', (t) => {
    t.dropColumn('all_hotels');
  });
  await knex.schema.dropTableIfExists('hotels');
}
