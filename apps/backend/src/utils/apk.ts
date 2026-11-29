import nodeApk from 'node-apk';
import { PACKAGE_NAME_PATTERN } from '@hle/shared';

const { Apk } = nodeApk;

export interface ApkInfo {
  packageName: string;
  versionCode: number;
  versionName: string;
  minSdk: number | null;
  targetSdk: number | null;
  /** The app's name in the default (or English) locale; null when it can't be resolved. */
  label: string | null;
}

export class ApkError extends Error {}

const sdk = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : null);

/**
 * Reads package name, version, SDK levels and label from an APK's binary manifest (and its
 * resource table, for labels such as @string/app_name).
 */
export async function readApk(file: string): Promise<ApkInfo> {
  const apk = new Apk(file);
  try {
    let manifest;
    try {
      manifest = await apk.getManifestInfo();
    } catch {
      throw new ApkError('This is not an Android app: it has no readable AndroidManifest.xml');
    }
    const packageName = String(manifest.package ?? '');
    const versionCode = Number(manifest.versionCode);
    if (!PACKAGE_NAME_PATTERN.test(packageName)) throw new ApkError('The app has no valid package name');
    if (!Number.isInteger(versionCode) || versionCode < 1) throw new ApkError('The app has no valid versionCode');
    const usesSdk = (manifest.raw.children['uses-sdk']?.[0]?.attributes ?? {}) as Record<string, unknown>;
    return {
      packageName,
      versionCode,
      versionName: typeof manifest.versionName === 'string' ? manifest.versionName.slice(0, 100) : '',
      minSdk: sdk(usesSdk.minSdkVersion),
      targetSdk: sdk(usesSdk.targetSdkVersion),
      label: await resolveLabel(apk, manifest.applicationLabel),
    };
  } finally {
    apk.close();
  }
}

async function resolveLabel(apk: InstanceType<typeof Apk>, label: unknown): Promise<string | null> {
  if (typeof label === 'string') return label.trim().slice(0, 120) || null;
  if (typeof label !== 'number') return null;
  try {
    const values = (await apk.getResources()).resolve(label) as { value: unknown; locale?: { language?: string } }[];
    const pick = values.find((v) => !v.locale?.language) ?? values.find((v) => v.locale?.language === 'en') ?? values[0];
    return typeof pick?.value === 'string' ? pick.value.trim().slice(0, 120) || null : null;
  } catch {
    return null;
  }
}
