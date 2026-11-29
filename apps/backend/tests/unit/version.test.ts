import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

const manifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('the running release', () => {
  it('is the backend package version when not set', async () => {
    vi.stubEnv('APP_VERSION', '');
    vi.stubEnv('APP_REVISION', '');
    const { appRevision, appVersion } = await import('../../src/config/version.js');
    expect(appVersion).toBe(manifest.version);
    expect(appRevision).toBeNull();
  });

  it('comes from the image a release built (APP_VERSION and APP_REVISION)', async () => {
    vi.stubEnv('APP_VERSION', ' 1.4.0-rc.2 ');
    vi.stubEnv('APP_REVISION', 'bc82f21');
    const { appRevision, appVersion } = await import('../../src/config/version.js');
    expect(appVersion).toBe('1.4.0-rc.2');
    expect(appRevision).toBe('bc82f21');
  });
});
