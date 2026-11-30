/** Remote assistance: staff see a TV's screen and press its remote from the web admin. */

export const ASSIST_KEYS = [
  'up', 'down', 'left', 'right', 'ok', 'back', 'home', 'menu',
  'volume_up', 'volume_down', 'mute', 'channel_up', 'channel_down', 'play_pause',
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9',
] as const;
export type AssistKey = (typeof ASSIST_KEYS)[number];

export const ASSIST_STATUSES = ['waiting_consent', 'active', 'ended'] as const;
export type AssistStatus = (typeof ASSIST_STATUSES)[number];

/**
 * Guest consent is asked for when the TV's room is occupied. Once the guest allowed a session,
 * later sessions in the same stay start at once (`granted_earlier`).
 */
export type AssistConsent = 'not_needed' | 'pending' | 'granted' | 'granted_earlier' | 'declined';

export const ASSIST_END_REASONS = ['ended_by_staff', 'declined', 'consent_timeout', 'tv_disconnected', 'tv_unreachable', 'time_limit', 'ended_on_tv'] as const;
export type AssistEndReason = (typeof ASSIST_END_REASONS)[number];

/**
 * What the TV can do right now. `full`: the whole screen / keys in any app (accessibility service on).
 * `launcher`: only while Hotel Launcher's own screens are showing. `none`: not at the moment.
 */
export type AssistReach = 'full' | 'launcher' | 'none';

export interface AssistCapabilities {
  screen: AssistReach;
  keys: AssistReach;
  /** The app in front, as the TV last reported. */
  foregroundApp: string | null;
}

export interface AssistSession {
  id: string;
  deviceId: string;
  deviceName: string;
  hotelId: string | null;
  hotelName: string | null;
  roomNumber: string | null;
  startedBy: string | null;
  status: AssistStatus;
  consent: AssistConsent;
  startedAt: string;
  endedAt: string | null;
  endReason: AssistEndReason | null;
  keyCount: number;
  capabilities: AssistCapabilities | null;
  logsCollectedAt: string | null;
  logsBytes: number | null;
}

/** Longest session; it ends by itself after this. */
export const ASSIST_MAX_MINUTES = 60;
/** How long the guest has to answer the consent prompt. */
export const ASSIST_CONSENT_SECONDS = 60;
/** Largest log text a TV may send. */
export const ASSIST_LOG_MAX_BYTES = 512 * 1024;
/** Largest screen frame (JPEG). */
export const ASSIST_FRAME_MAX_BYTES = 600 * 1024;

// ---- Socket messages ----

/** Server → TV. */
export interface AssistStartMessage {
  sessionId: string;
  /** Shown to the guest: who wants to help. */
  staffName: string;
  needsConsent: boolean;
  consentSeconds: number;
}

export interface AssistKeyMessage {
  sessionId: string;
  key: AssistKey;
}

export interface AssistEndMessage {
  sessionId: string;
  reason: AssistEndReason;
}

/** TV → server. */
export interface AssistConsentMessage {
  sessionId: string;
  granted: boolean;
}

export interface AssistStateMessage extends AssistCapabilities {
  sessionId: string;
}

export interface AssistFrameMessage {
  sessionId: string;
  /** JPEG bytes. */
  image: ArrayBuffer | Uint8Array;
  width: number;
  height: number;
}

/** Server → admin, in the session's room. */
export interface AssistFrameEvent {
  sessionId: string;
  image: ArrayBuffer;
  width: number;
  height: number;
  at: string;
}

export interface AssistAck {
  ok: boolean;
  error?: string;
}

/** Server → TV: take one picture of the screen now. */
export interface AssistScreenshotMessage {
  /** Who asked, for the TV's log. */
  staffName: string;
}

/** TV → server, as the acknowledgement of assistScreenshot. */
export interface AssistScreenshotAck extends AssistAck {
  /** The JPEG, as base64 text (or bytes). */
  image?: string | ArrayBuffer | Uint8Array;
  width?: number;
  height?: number;
  /** `full`: the whole screen, any app. `launcher`: only Hotel Launcher's own screen could be captured. */
  reach?: AssistReach;
}

/** A picture of what a TV showed, as the web admin receives it. Screenshots are never stored. */
export interface AssistScreenshot {
  deviceId: string;
  /** `data:image/jpeg;base64,...` */
  image: string;
  width: number;
  height: number;
  reach: AssistReach;
  takenAt: string;
}

/** How long the TV has to answer a screenshot request. */
export const ASSIST_SCREENSHOT_TIMEOUT_SECONDS = 15;
