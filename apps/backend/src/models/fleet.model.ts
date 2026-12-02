import type { Alert, AlertSeverity, AlertStatus, Device, DeviceMetrics, DeviceStatus, EnrollmentToken, Hotel, HotelStatus, ManagementMode, Room, RoomStatus, RoomStay } from '@hle/shared';
import { parseJson, toIso, toIsoRequired } from '../utils/time.js';
import { secretBox } from '../security/secret-box.js';

type Ts = string | Date;

export interface HotelRow {
  id: string;
  code: string;
  name: string;
  timezone: string;
  address_line: string;
  city: string;
  country: string | null;
  phone: string;
  email: string;
  default_language: string;
  status: HotelStatus;
  notes: string;
  guest_languages: unknown;
  welcome_messages: unknown;
  check_in_time: string;
  check_out_time: string;
  wifi_ssid: string;
  wifi_password: string;
  logo_file: string | null;
  /** Secret of the web welcome page address; see the web_welcome_page migration. */
  web_page_key?: string | null;
  accent_color: string;
  theme_id: string | null;
  lineup_id: string | null;
  created_at: Ts;
  updated_at: Ts;
}

/** Public URL path of a hotel's logo file; files are content-addressed so the path changes with the image. */
export const hotelLogoUrl = (row: Pick<HotelRow, 'id' | 'logo_file'>): string | null => (row.logo_file ? `/media/hotels/${row.id}/${row.logo_file}` : null);

export function hotelGuestLanguages(row: Pick<HotelRow, 'guest_languages' | 'default_language'>): string[] {
  const list = parseJson<string[]>(row.guest_languages) ?? [];
  return list.includes(row.default_language) ? list : [row.default_language, ...list];
}

export interface HotelCounts {
  roomCount: number;
  deviceCount: number;
  onlineCount: number;
}

export function toHotel(row: HotelRow, counts: HotelCounts, names: { theme?: string; lineup?: string } = {}): Hotel {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    timezone: row.timezone,
    addressLine: row.address_line,
    city: row.city,
    country: row.country,
    phone: row.phone,
    email: row.email,
    defaultLanguage: row.default_language,
    status: row.status,
    notes: row.notes,
    guestLanguages: hotelGuestLanguages(row),
    welcomeMessages: parseJson<Record<string, string>>(row.welcome_messages) ?? {},
    checkInTime: row.check_in_time,
    checkOutTime: row.check_out_time,
    wifiSsid: row.wifi_ssid,
    wifiPassword: secretBox.open(row.wifi_password),
    logoUrl: hotelLogoUrl(row),
    accentColor: row.accent_color,
    themeId: row.theme_id ?? null,
    themeName: row.theme_id ? (names.theme ?? null) : null,
    lineupId: row.lineup_id ?? null,
    lineupName: row.lineup_id ? (names.lineup ?? null) : null,
    ...counts,
    createdAt: toIsoRequired(row.created_at),
    updatedAt: toIsoRequired(row.updated_at),
  };
}

export interface RoomRow {
  id: string;
  hotel_id: string;
  number: string;
  floor: string;
  room_type: string;
  status: RoomStatus;
  occupied: boolean | number;
  notes: string;
  created_at: Ts;
  updated_at: Ts;
}

export interface RoomExtras {
  deviceCount: number;
  onlineDeviceCount: number;
  currentStay: RoomStay | null;
}

export function toRoom(row: RoomRow, extras: RoomExtras): Room {
  return {
    id: row.id,
    hotelId: row.hotel_id,
    number: row.number,
    floor: row.floor,
    roomType: row.room_type,
    status: row.status,
    occupied: Boolean(row.occupied),
    notes: row.notes,
    ...extras,
    createdAt: toIsoRequired(row.created_at),
    updatedAt: toIsoRequired(row.updated_at),
  };
}

export interface RoomStayRow {
  id: string;
  hotel_id: string;
  room_id: string;
  guest_name: string;
  language: string | null;
  arrival_date: string;
  departure_date: string | null;
  notes: string;
  checked_in_at: Ts;
  checked_in_by: string | null;
  checked_out_at: Ts | null;
  checked_out_by: string | null;
}

/** Stay row joined with the e-mails of the staff who checked the guest in and out. */
export interface RoomStayListRow extends RoomStayRow {
  checked_in_by_email: string | null;
  checked_out_by_email: string | null;
}

export function toRoomStay(row: RoomStayListRow): RoomStay {
  return {
    id: row.id,
    hotelId: row.hotel_id,
    roomId: row.room_id,
    guestName: row.guest_name,
    language: row.language,
    arrivalDate: row.arrival_date,
    departureDate: row.departure_date,
    notes: row.notes,
    checkedInAt: toIsoRequired(row.checked_in_at),
    checkedInBy: row.checked_in_by_email,
    checkedOutAt: toIso(row.checked_out_at),
    checkedOutBy: row.checked_out_by_email,
  };
}

export interface EnrollmentTokenRow {
  id: string;
  hotel_id: string;
  token_hash: string;
  label: string;
  max_uses: number;
  use_count: number;
  expires_at: Ts;
  revoked_at: Ts | null;
  created_by: string | null;
  created_at: Ts;
}

export function toEnrollmentToken(row: EnrollmentTokenRow): EnrollmentToken {
  return {
    id: row.id,
    hotelId: row.hotel_id,
    label: row.label,
    maxUses: row.max_uses,
    useCount: row.use_count,
    expiresAt: toIsoRequired(row.expires_at),
    revokedAt: toIso(row.revoked_at),
    createdAt: toIsoRequired(row.created_at),
  };
}

export interface DeviceRow {
  id: string;
  hotel_id: string | null;
  room_id: string | null;
  name: string;
  hardware_id: string;
  secret_hash: string;
  serial: string;
  mac_address: string;
  manufacturer: string;
  model: string;
  android_version: string;
  sdk_int: number;
  launcher_version: string;
  launcher_version_code?: number | string | null;
  ip_address: string;
  status: DeviceStatus;
  metrics: unknown;
  management_mode?: ManagementMode | null;
  last_seen_at: Ts | null;
  registered_at: Ts;
  updated_at: Ts;
}

/** A device row joined with its hotel and room names. */
export interface DeviceListRow extends DeviceRow {
  hotel_name: string | null;
  room_number: string | null;
}

export function toDevice(row: DeviceListRow, tags: string[] = []): Device {
  return {
    id: row.id,
    hotelId: row.hotel_id,
    hotelName: row.hotel_name,
    roomId: row.room_id,
    roomNumber: row.room_number,
    name: row.name,
    hardwareId: row.hardware_id,
    serial: row.serial,
    macAddress: row.mac_address,
    manufacturer: row.manufacturer,
    model: row.model,
    androidVersion: row.android_version,
    sdkInt: Number(row.sdk_int),
    launcherVersion: row.launcher_version,
    launcherVersionCode: row.launcher_version_code == null ? null : Number(row.launcher_version_code),
    ipAddress: row.ip_address,
    status: row.status,
    metrics: parseJson<DeviceMetrics>(row.metrics),
    lastSeenAt: toIso(row.last_seen_at),
    registeredAt: toIsoRequired(row.registered_at),
    tags,
    managementMode: row.management_mode ?? null,
  };
}

export interface AlertRow {
  id: string;
  hotel_id: string | null;
  device_id: string | null;
  type: string;
  severity: AlertSeverity;
  message: string;
  status: AlertStatus;
  details: unknown;
  raised_at: Ts;
  acknowledged_at: Ts | null;
  acknowledged_by: string | null;
  resolved_at: Ts | null;
}

export interface AlertListRow extends AlertRow {
  hotel_name: string | null;
  device_name: string | null;
}

export function toAlert(row: AlertListRow): Alert {
  return {
    id: row.id,
    hotelId: row.hotel_id,
    hotelName: row.hotel_name,
    deviceId: row.device_id,
    deviceName: row.device_name,
    type: row.type,
    severity: row.severity,
    message: row.message,
    status: row.status,
    details: parseJson<Record<string, unknown>>(row.details),
    raisedAt: toIsoRequired(row.raised_at),
    acknowledgedAt: toIso(row.acknowledged_at),
    resolvedAt: toIso(row.resolved_at),
  };
}
