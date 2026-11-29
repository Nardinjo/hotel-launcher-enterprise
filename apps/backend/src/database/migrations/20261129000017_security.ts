import type { Knex } from 'knex';

/** Phase 17: two-step sign-in, a tamper-evident audit log and room for encrypted secrets. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('users', (t) => {
    /** Authenticator secret (encrypted). Set once two-step sign-in is turned on. */
    t.text('totp_secret').nullable();
    /** Secret offered during set-up, until the user confirms it with a code (encrypted). */
    t.text('totp_pending_secret').nullable();
    t.timestamp('totp_enabled_at', { useTz: true }).nullable();
    /** The last 30-second step a code was accepted for: a code works once. */
    t.bigInteger('totp_last_step').nullable();
  });

  await knex.schema.createTable('user_recovery_codes', (t) => {
    t.uuid('id').primary();
    t.uuid('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    /** SHA-256 of the normalised code. */
    t.string('code_hash', 64).notNullable();
    t.timestamp('used_at', { useTz: true }).nullable();
    t.timestamp('created_at', { useTz: true }).notNullable();
    t.index(['user_id']);
  });

  await knex.schema.alterTable('audit_logs', (t) => {
    /** Position in the hash chain, given when the entry is sealed (a few seconds after it is written). */
    t.bigInteger('seq').nullable().unique();
    t.string('prev_hash', 64).nullable();
    t.string('hash', 64).nullable();
  });

  // Encrypted values are longer than the plain ones these columns were sized for. SQLite does not
  // enforce string lengths, so only PostgreSQL needs the change.
  if (knex.client.config.client === 'pg') {
    await knex.raw('ALTER TABLE hotels ALTER COLUMN wifi_password TYPE text');
    await knex.raw('ALTER TABLE notification_channels ALTER COLUMN url TYPE text');
    await knex.raw('ALTER TABLE notification_channels ALTER COLUMN secret TYPE text');
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('audit_logs', (t) => {
    t.dropUnique(['seq']);
    t.dropColumns('seq', 'prev_hash', 'hash');
  });
  await knex.schema.dropTable('user_recovery_codes');
  await knex.schema.alterTable('users', (t) => {
    t.dropColumns('totp_secret', 'totp_pending_secret', 'totp_enabled_at', 'totp_last_step');
  });
}
