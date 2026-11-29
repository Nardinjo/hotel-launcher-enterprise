import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UI_TEST_ADMIN, UI_TEST_ORIGIN, UI_TEST_PORT } from './server';

const backend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend');

/** Starts the real API on a fresh database once for all UI tests, and stops it afterwards. */
export default async function setup(): Promise<() => Promise<void>> {
  const child: ChildProcess = spawn(process.execPath, ['--import', 'tsx', 'scripts/test-server.ts'], {
    cwd: backend,
    env: { ...process.env, PORT: String(UI_TEST_PORT), TEST_ADMIN_EMAIL: UI_TEST_ADMIN.email, TEST_ADMIN_PASSWORD: UI_TEST_ADMIN.password, CORS_ORIGINS: UI_TEST_ORIGIN },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  const exited = new Promise<never>((_, reject) => child.once('exit', (code) => reject(new Error(`The UI test API server stopped (exit ${code})`))));
  const deadline = Date.now() + 60_000;
  for (;;) {
    try {
      const res = await fetch(`${UI_TEST_ORIGIN}/api/v1/health`);
      if (res.ok) break;
    } catch {
      // not listening yet
    }
    if (Date.now() > deadline) {
      child.kill();
      throw new Error('The UI test API server did not start within 60 s');
    }
    await Promise.race([new Promise((r) => setTimeout(r, 250)), exited]);
  }
  exited.catch(() => undefined);
  return async () => {
    child.removeAllListeners('exit');
    child.kill('SIGTERM');
    await new Promise((r) => child.once('exit', r));
  };
}
