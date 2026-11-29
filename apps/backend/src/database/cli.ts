import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { db } from './knex.js';
import { createSuperAdmin, migrateLatest, syncAccessControl } from './bootstrap.js';
import { migrationSource } from './migrations/index.js';

async function prompt(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

async function main(): Promise<void> {
  const [command] = process.argv.slice(2);
  switch (command) {
    case 'migrate': {
      const applied = await migrateLatest();
      console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date');
      break;
    }
    case 'rollback': {
      const [, rolledBack] = (await db.migrate.rollback({ migrationSource })) as [number, string[]];
      console.log(rolledBack.length ? `Rolled back: ${rolledBack.join(', ')}` : 'Nothing to roll back');
      break;
    }
    case 'seed': {
      await migrateLatest();
      await syncAccessControl();
      console.log('Permissions and built-in roles are in sync');
      break;
    }
    case 'create-admin': {
      const { values } = parseArgs({
        args: process.argv.slice(3),
        options: { email: { type: 'string' }, name: { type: 'string' } },
      });
      await migrateLatest();
      await syncAccessControl();
      const email = values.email ?? (await prompt('Email: '));
      const fullName = values.name ?? (await prompt('Full name: '));
      const password = process.env.ADMIN_PASSWORD ?? (await prompt('Password (min 12 chars, upper, lower, digit): '));
      const id = await createSuperAdmin({ email, fullName, password });
      console.log(`Created Super Administrator ${email} (${id})`);
      break;
    }
    case 'add-launcher-build': {
      // Used by update.sh: the release's launcher APK appears under Launcher updates.
      const { values, positionals } = parseArgs({ args: process.argv.slice(3), options: { notes: { type: 'string' } }, allowPositionals: true });
      const file = positionals[0];
      if (!file) throw new Error('Usage: cli.ts add-launcher-build <file.apk> [--notes text]');
      await migrateLatest();
      const { otaService } = await import('../services/ota.service.js');
      const { build, added } = await otaService.importReleaseBuild(file, values.notes ?? '');
      console.log(`${added ? 'Added' : 'Already listed:'} launcher ${build.versionName || build.versionCode} (code ${build.versionCode}) under Launcher updates`);
      break;
    }
    default:
      console.error('Usage: cli.ts <migrate|rollback|seed|create-admin [--email x --name y]|add-launcher-build <file.apk> [--notes text]>');
      process.exitCode = 1;
  }
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => db.destroy());
