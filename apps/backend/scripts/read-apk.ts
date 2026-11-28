/**
 * Prints what the server reads from an APK, as it would on upload:
 *   npm run read-apk -w @hle/backend -- app.apk [--expect-package com.x] [--expect-label "Name"]
 * Exits with 1 when an expectation does not hold (used in CI against the launcher's own APK).
 */
import { readApk } from '../src/utils/apk.js';

const args = process.argv.slice(2);
const file = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--expect'));
const expect = (flag: string) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};
if (!file) {
  console.error('Usage: read-apk <file.apk> [--expect-package <name>] [--expect-label <label>]');
  process.exit(2);
}
const info = await readApk(file);
console.log(JSON.stringify(info, null, 2));
const failures = [
  expect('--expect-package') !== undefined && info.packageName !== expect('--expect-package') ? `package ${info.packageName}` : null,
  expect('--expect-label') !== undefined && info.label !== expect('--expect-label') ? `label ${info.label}` : null,
].filter(Boolean);
if (failures.length) {
  console.error(`Unexpected ${failures.join(', ')}`);
  process.exit(1);
}
