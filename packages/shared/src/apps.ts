/**
 * App distribution: a catalog of Android apps (uploaded APKs or apps already on the TVs), rolled out
 * per hotel at a chosen release, shown on the TV home screen, with install results reported by TVs.
 */

export const APK_MAX_BYTES = 300 * 1024 * 1024;
export const APP_ICON_MAX_BYTES = 5 * 1024 * 1024;
export const APP_CATEGORIES = ['streaming', 'music', 'news', 'kids', 'games', 'hotel', 'utilities', 'other'] as const;
export type AppCategory = (typeof APP_CATEGORIES)[number];
/** Java package names: dot-separated segments starting with a letter. */
export const PACKAGE_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;

export interface AppRelease {
  id: string;
  appId: string;
  versionCode: number;
  versionName: string;
  minSdk: number | null;
  targetSdk: number | null;
  sizeBytes: number;
  sha256: string;
  notes: string;
  uploadedBy: string | null;
  uploadedAt: string;
}

/** A hotel's rollout of an app. */
export interface HotelAppRollout {
  hotelId: string;
  hotelName: string;
  /** The release its TVs install; null to only show the app where it is already installed. */
  releaseId: string | null;
  versionCode: number | null;
  showOnHome: boolean;
}

export interface InstallSummary {
  /** TVs of the hotels rolling the app out (within the user's access). */
  devices: number;
  /** On the target release (or with the app installed, for apps without one). */
  upToDate: number;
  pending: number;
  failed: number;
}

export interface ManagedApp {
  id: string;
  packageName: string;
  label: string;
  description: string;
  category: AppCategory;
  iconUrl: string | null;
  /** Releases newest first; empty for apps that come preinstalled on the TVs. */
  releases: AppRelease[];
  hotels: HotelAppRollout[];
  installs: InstallSummary;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAppRequest {
  packageName: string;
  label: string;
  description?: string;
  category?: AppCategory;
}

export interface UpdateAppRequest {
  label?: string;
  description?: string;
  category?: AppCategory;
}

export interface ApkUploadResult {
  app: ManagedApp;
  release: AppRelease;
  /** True when the upload created the app (its package was not in the catalog). */
  createdApp: boolean;
}

export interface HotelAppInput {
  hotelId: string;
  releaseId: string | null;
  showOnHome: boolean;
}

export const APP_INSTALL_STATES = ['installed', 'pending', 'downloading', 'installing', 'failed', 'needs_device_owner', 'not_installed'] as const;
export type AppInstallState = (typeof APP_INSTALL_STATES)[number];

/** One TV's state for one app, as the TV last reported it. */
export interface DeviceAppInstall {
  deviceId: string;
  deviceName: string;
  hotelId: string;
  hotelName: string;
  roomNumber: string | null;
  online: boolean;
  /** Installed version, or null when the app is not installed. */
  versionCode: number | null;
  versionName: string | null;
  state: AppInstallState;
  error: string | null;
  /** The version the TV should have; null when the hotel only shows the app. */
  targetVersionCode: number | null;
  reportedAt: string | null;
}

/** What a TV gets in its config for each app of its hotel, in home-screen order. */
export interface DeviceApp {
  appId: string;
  packageName: string;
  label: string;
  iconUrl: string | null;
  showOnHome: boolean;
  /** The release to install; null when the app is only shown if already installed. */
  release: { id: string; versionCode: number; versionName: string; sha256: string; sizeBytes: number; downloadPath: string } | null;
}

/** POST /device/apps/report body. */
export interface DeviceAppReport {
  apps: { packageName: string; versionCode: number | null; versionName: string | null; state: AppInstallState; error?: string | null }[];
}
