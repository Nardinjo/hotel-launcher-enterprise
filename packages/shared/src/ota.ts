/**
 * Over-the-air updates of the Hotel Launcher itself: uploaded launcher builds are rolled out to
 * TVs by campaigns, in stages and inside each hotel's maintenance window.
 */

export const LAUNCHER_PACKAGE_DEFAULT = 'com.hle.launcher';

/** A launcher APK uploaded for OTA. */
export interface LauncherBuild {
  id: string;
  versionCode: number;
  versionName: string;
  minSdk: number | null;
  targetSdk: number | null;
  sizeBytes: number;
  sha256: string;
  notes: string;
  uploadedBy: string | null;
  uploadedAt: string;
  /** TVs (within the user's access) that last reported this version. */
  deviceCount: number;
  /** Campaigns that roll this build out; a build in use cannot be deleted. */
  campaignCount: number;
}

export const OTA_CAMPAIGN_STATUSES = ['draft', 'running', 'paused', 'completed', 'cancelled'] as const;
export type OtaCampaignStatus = (typeof OTA_CAMPAIGN_STATUSES)[number];

/** Rollout stages offered by the dashboard; any whole percentage is accepted. */
export const OTA_ROLLOUT_STAGES = [5, 10, 25, 50, 100] as const;

export const OTA_DEVICE_STATES = ['waiting', 'downloading', 'installing', 'updated', 'failed', 'needs_device_owner'] as const;
export type OtaDeviceState = (typeof OTA_DEVICE_STATES)[number];

export interface OtaProgress {
  /** TVs the campaign currently reaches (its hotels, tags and rollout percentage). */
  targeted: number;
  updated: number;
  inProgress: number;
  failed: number;
  waiting: number;
  /** TVs in the campaign's hotels and tags not reached yet at this rollout percentage. */
  notYetReached: number;
}

export interface OtaCampaign {
  id: string;
  name: string;
  buildId: string;
  buildVersionCode: number;
  buildVersionName: string;
  status: OtaCampaignStatus;
  hotels: { id: string; name: string }[];
  /** Set when the campaign installs its build on this one TV only (picked on the TV's page). */
  device: { id: string; name: string } | null;
  /** TVs must carry at least one of these tags; empty for every TV of the hotels. */
  tags: string[];
  /** Share of the matching TVs that get the update, 1-100. Raising it adds TVs; it never drops any. */
  rolloutPercent: number;
  /** Hotel-local "HH:MM" window in which TVs install; equal start and end means any time. */
  windowStart: string;
  windowEnd: string;
  /** Pause the campaign by itself once this many TVs failed; 0 never pauses. */
  pauseAfterFailures: number;
  progress: OtaProgress;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface OtaCampaignInput {
  name: string;
  buildId: string;
  hotelIds: string[];
  tags: string[];
  rolloutPercent: number;
  windowStart: string;
  windowEnd: string;
  pauseAfterFailures: number;
}

export type OtaCampaignAction = 'start' | 'pause' | 'resume' | 'cancel';

/** One TV's progress in a campaign. */
export interface OtaDeviceProgress {
  deviceId: string;
  deviceName: string;
  hotelId: string;
  hotelName: string;
  roomNumber: string | null;
  online: boolean;
  /** The launcher version the TV last reported. */
  launcherVersion: string;
  launcherVersionCode: number | null;
  state: OtaDeviceState;
  error: string | null;
  updatedAt: string | null;
}

/** What a TV gets in its config when a running campaign reaches it. */
export interface DeviceOta {
  campaignId: string;
  build: { id: string; versionCode: number; versionName: string; sha256: string; sizeBytes: number; downloadPath: string };
  windowStart: string;
  windowEnd: string;
  /**
   * Picked for this one TV with "Install now": install at once, even outside the window or while
   * the TV is in use, and ask on the TV when it cannot install silently.
   */
  immediate: boolean;
}

/** POST /device/ota/report body. "waiting" carries why the TV has not started yet. */
export interface DeviceOtaReport {
  campaignId: string;
  state: OtaDeviceState;
  error?: string | null;
}

/** "HH:MM", 00:00-23:59. */
export const TIME_OF_DAY_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
