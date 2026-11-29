import { readFileSync } from 'node:fs';

/** This file sits in src/config or dist/config; the package manifest is two levels up in both. */
const manifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string };

/**
 * The running release. Release images set APP_VERSION from the git tag (for example 1.4.0);
 * otherwise it is the backend package version.
 */
export const appVersion: string = process.env.APP_VERSION?.trim() || manifest.version;

/** The commit the image was built from, when known. */
export const appRevision: string | null = process.env.APP_REVISION?.trim() || null;
