import type { DeviceApp } from './apps.js';
import type { DeviceBranding } from './branding.js';
import type { ManagementMode } from './commands.js';
import type { DeviceOta } from './ota.js';
import type { DeviceMediaSchedule } from './media.js';
import type { DeviceMessage } from './messaging.js';
import type { DeviceWakeUpAlarm, DeviceWelcome } from './welcome.js';
export type HotelStatus = 'active' | 'inactive';

export interface Hotel {
  id: string;
  code: string;
  name: string;
  timezone: string;
  addressLine: string;
  city: string;
  country: string | null;
  phone: string;
  email: string;
  defaultLanguage: string;
  status: HotelStatus;
  notes: string;
  /** Languages offered to guests on the TV; always includes defaultLanguage. */
  guestLanguages: string[];
  /** Welcome text per guest language, keyed by language code. */
  welcomeMessages: Record<string, string>;
  /** Local times, HH:MM. */
  checkInTime: string;
  checkOutTime: string;
  wifiSsid: string;
  wifiPassword: string;
  /** Path of the logo under the server origin (e.g. /media/hotels/…/logo-ab12.png), or null. */
  logoUrl: string | null;
  /** Brand colour used on TV screens, #RRGGBB. */
  accentColor: string;
  /** Brand theme the hotel's TVs use; null for the built-in look. */
  themeId: string | null;
  themeName: string | null;
  /** Channel lineup the hotel's TVs show; null for none. */
  lineupId: string | null;
  lineupName: string | null;
  roomCount: number;
  deviceCount: number;
  onlineCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface HotelInput {
  code: string;
  name: string;
  timezone: string;
  addressLine?: string;
  city?: string;
  country?: string | null;
  phone?: string;
  email?: string;
  defaultLanguage?: string;
  status?: HotelStatus;
  notes?: string;
  guestLanguages?: string[];
  welcomeMessages?: Record<string, string>;
  checkInTime?: string;
  checkOutTime?: string;
  wifiSsid?: string;
  wifiPassword?: string;
  accentColor?: string;
}

/** Languages the guest UI can be offered in, with their own names. */
export const GUEST_LANGUAGES: Record<string, string> = {
  en: 'English',
  ar: 'العربية',
  it: 'Italiano',
  fr: 'Français',
  de: 'Deutsch',
  es: 'Español',
  sq: 'Shqip',
  tr: 'Türkçe',
  ru: 'Русский',
  zh: '中文',
  pt: 'Português',
  nl: 'Nederlands',
  el: 'Ελληνικά',
  ja: '日本語',
  ko: '한국어',
};

export const ROOM_IMPORT_MAX_ROWS = 5000;

export interface RoomImportIssue {
  /** 1-based line number in the uploaded file. */
  line: number;
  message: string;
}

export interface RoomImportResult {
  dryRun: boolean;
  /** False when the file had errors; nothing is written in that case. */
  applied: boolean;
  rows: number;
  created: number;
  updated: number;
  unchanged: number;
  errors: RoomImportIssue[];
}

/** What a TV needs to render its guest home screen; served to the TV with its device credentials. */
export interface DeviceConfig {
  device: { id: string; name: string };
  hotel: {
    id: string;
    name: string;
    timezone: string;
    phone: string;
    defaultLanguage: string;
    guestLanguages: string[];
    welcomeMessages: Record<string, string>;
    checkInTime: string;
    checkOutTime: string;
    wifiSsid: string;
    wifiPassword: string;
    logoUrl: string | null;
    accentColor: string;
  } | null;
  room: { id: string; number: string; floor: string } | null;
  /** The checked-in guest of the TV's room; null when the room is vacant. */
  guest: {
    name: string;
    language: string | null;
    departureDate: string | null;
    /** Changes with each check-in. */
    stayId: string;
    /** The guest has stayed at this hotel before (an earlier stay under the same name). */
    returning: boolean;
  } | null;
  branding: DeviceBranding;
  /** The hotel's welcome screen; null when it is switched off. */
  welcome: DeviceWelcome | null;
  /** The room's wake-up alarm; null when none is set or guests cannot set alarms. */
  wakeUpAlarm: DeviceWakeUpAlarm | null;
  /** Present when the hotel has a channel lineup; fetch GET /device/channels when `version` changes. */
  iptv: { lineupId: string; version: number; channelCount: number; guideUpdatedAt: string | null } | null;
  /** The hotel's apps in home-screen order; TVs install the given releases and report back. */
  apps: DeviceApp[];
  /** A launcher update this TV should install in its window, or null. */
  ota: DeviceOta | null;
  /** Signage and screensaver schedules for this TV, judged on the TV against the hotel's clock. */
  media: DeviceMediaSchedule[];
  /** Messages for this TV that are showing now, newest first; fetching marks them delivered. */
  messages: DeviceMessage[];
  generatedAt: string;
}

export const ROOM_STATUSES = ['available', 'maintenance', 'out_of_order'] as const;
export type RoomStatus = (typeof ROOM_STATUSES)[number];

export interface Room {
  id: string;
  hotelId: string;
  number: string;
  floor: string;
  roomType: string;
  status: RoomStatus;
  occupied: boolean;
  notes: string;
  deviceCount: number;
  /** TVs in the room that are reachable (online or warning). */
  onlineDeviceCount: number;
  /** The guest currently checked in, if any. */
  currentStay: RoomStay | null;
  createdAt: string;
  updatedAt: string;
}

export interface RoomStay {
  id: string;
  hotelId: string;
  roomId: string;
  guestName: string;
  /** Guest's preferred language for the TV, or null to use the hotel default. */
  language: string | null;
  /** Hotel-local dates, YYYY-MM-DD. */
  arrivalDate: string;
  departureDate: string | null;
  notes: string;
  checkedInAt: string;
  checkedInBy: string | null;
  checkedOutAt: string | null;
  checkedOutBy: string | null;
}

export interface CheckInRequest {
  guestName: string;
  language?: string | null;
  departureDate?: string | null;
  notes?: string;
}

export interface BulkRoomStatusRequest {
  roomIds: string[];
  status: RoomStatus;
}

export interface RoomInput {
  number: string;
  floor?: string;
  roomType?: string;
  status?: RoomStatus;
  occupied?: boolean;
  notes?: string;
}

export type DeviceStatus = 'online' | 'offline' | 'warning';

/** Live health values reported by a TV in each heartbeat. */
export interface DeviceMetrics {
  cpuPercent?: number;
  memoryUsedMb?: number;
  memoryTotalMb?: number;
  storageUsedMb?: number;
  storageTotalMb?: number;
  temperatureC?: number;
  uptimeSeconds?: number;
  wifiRssi?: number;
  networkType?: 'ethernet' | 'wifi' | 'other';
  foregroundApp?: string;
}

export interface Device {
  id: string;
  hotelId: string | null;
  hotelName: string | null;
  roomId: string | null;
  roomNumber: string | null;
  name: string;
  hardwareId: string;
  serial: string;
  macAddress: string;
  manufacturer: string;
  model: string;
  androidVersion: string;
  sdkInt: number;
  launcherVersion: string;
  /** The launcher's versionCode, which OTA compares; null until a launcher that reports it checks in. */
  launcherVersionCode: number | null;
  ipAddress: string;
  status: DeviceStatus;
  metrics: DeviceMetrics | null;
  lastSeenAt: string | null;
  registeredAt: string;
  /** Free-form labels such as "lobby" or "suites", used to filter and target TVs. */
  tags: string[];
  /** How the launcher is provisioned, as last reported; null before the first report. */
  managementMode: ManagementMode | null;
}

/** Lower-case letters, digits and dashes, 1-40 characters. */
export const DEVICE_TAG_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const DEVICE_MAX_TAGS = 20;
/** How far back device health history can be requested. */
export const DEVICE_HISTORY_MAX_HOURS = 14 * 24;

/** Heartbeat metrics sampled every 5 minutes. Percentages are 0-100. */
export interface DeviceMetricSample {
  takenAt: string;
  cpuPercent: number | null;
  memoryUsedPercent: number | null;
  storageUsedPercent: number | null;
  temperatureC: number | null;
  wifiRssi: number | null;
}

export type DeviceEventType = 'registered' | 're_enrolled' | 'online' | 'offline' | 'replaced' | 'address_changed';

export interface DeviceEvent {
  id: string;
  type: DeviceEventType;
  occurredAt: string;
  details: Record<string, unknown> | null;
}

export interface DeviceHistory {
  from: string;
  to: string;
  samples: DeviceMetricSample[];
  /** Connection events in the window, newest first (at most 200). */
  events: DeviceEvent[];
  /** Share of the window the TV was connected, 0-100; null when nothing is known about it. */
  availabilityPercent: number | null;
}

export interface FacetValue {
  value: string;
  count: number;
}

/** Distinct values across the TVs a user can see, for filters. */
export interface DeviceFacets {
  manufacturers: FacetValue[];
  models: FacetValue[];
  launcherVersions: FacetValue[];
  androidVersions: FacetValue[];
  tags: FacetValue[];
}

export interface BulkDeviceTagsRequest {
  deviceIds: string[];
  add?: string[];
  remove?: string[];
}

export interface DeviceReplaceRequest {
  /** The newly enrolled TV that takes over the old one's name, room and tags. */
  replacementId: string;
}

export interface EnrollmentToken {
  id: string;
  hotelId: string;
  label: string;
  maxUses: number;
  useCount: number;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
  /** Present only in the response that creates the token. */
  code?: string;
}

/** Body a TV sends to enrol itself. */
export interface DeviceRegistrationRequest {
  enrollmentCode: string;
  hardwareId: string;
  serial?: string;
  macAddress?: string;
  manufacturer?: string;
  model?: string;
  androidVersion?: string;
  sdkInt?: number;
  launcherVersion?: string;
  launcherVersionCode?: number;
}

export interface DeviceRegistrationResponse {
  deviceId: string;
  deviceSecret: string;
  hotelId: string;
  hotelName: string;
}

/**
 * Pairing without codes: a freshly installed TV announces itself and waits, with no access to
 * anything, until an admin adds it to a hotel (and optionally a room) in the web admin.
 */
export interface PairingAnnounceRequest {
  hardwareId: string;
  serial?: string;
  macAddress?: string;
  manufacturer?: string;
  model?: string;
  androidVersion?: string;
  sdkInt?: number;
  launcherVersion?: string;
  launcherVersionCode?: number;
  /** The TV's own address on the hotel network, shown to staff. */
  ipAddress?: string;
}

export interface PairingAnnounceResponse {
  pendingId: string;
  /** Shown only here. The TV polls with it and, once added, uses it as its device secret. */
  pendingSecret: string;
  /** Short code the TV shows on screen so staff can tell TVs apart in the list. Never typed. */
  pairingCode: string;
}

export type PairingStatus =
  | { status: 'pending'; pairingCode: string }
  | { status: 'claimed'; deviceId: string; hotelId: string; hotelName: string };

/** A TV waiting to be added, as the web admin lists it. */
export interface PendingDevice {
  id: string;
  pairingCode: string;
  hardwareId: string;
  serial: string;
  macAddress: string;
  manufacturer: string;
  model: string;
  androidVersion: string;
  launcherVersion: string;
  ipAddress: string;
  /** Polled within the last minute. */
  online: boolean;
  /** Reaches the server from the same internet address as the staff member looking at the list, so it is on their network. */
  sameNetwork: boolean;
  firstSeenAt: string;
  lastSeenAt: string;
  /** This TV was added before (same hardware id): adding it again keeps its history. */
  knownDevice: { id: string; name: string; hotelName: string | null; roomNumber: string | null } | null;
}

export interface ClaimPendingDeviceRequest {
  hotelId: string;
  roomId?: string | null;
  name?: string;
}

/** A pending TV that has not polled for this long is counted offline in the list. */
export const PENDING_DEVICE_ONLINE_SECONDS = 60;

export type AlertSeverity = 'info' | 'warning' | 'critical';
export type AlertStatus = 'open' | 'acknowledged' | 'resolved';

export interface Alert {
  id: string;
  hotelId: string | null;
  hotelName: string | null;
  deviceId: string | null;
  deviceName: string | null;
  type: string;
  severity: AlertSeverity;
  message: string;
  status: AlertStatus;
  details: Record<string, unknown> | null;
  raisedAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
}

export interface DashboardSummary {
  hotels: { total: number; active: number };
  rooms: { total: number; occupied: number; outOfService: number };
  devices: { total: number; online: number; offline: number; warning: number; unassigned: number };
  alerts: { open: number; critical: number };
  generatedAt: string;
}

export interface FleetTrendPoint {
  at: string;
  online: number;
  offline: number;
  warning: number;
}

export interface BreakdownItem {
  label: string;
  count: number;
}

export interface SystemHealth {
  status: 'ok' | 'degraded';
  uptimeSeconds: number;
  version: string;
  nodeVersion: string;
  memory: { rssMb: number; heapUsedMb: number };
  loadAverage: number[];
  database: { client: string; latencyMs: number | null; status: 'up' | 'down' };
  realtime: { adminClients: number; deviceClients: number };
}

