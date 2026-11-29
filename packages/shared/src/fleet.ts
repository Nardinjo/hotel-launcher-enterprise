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
  createdAt: string;
  updatedAt: string;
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
  ipAddress: string;
  status: DeviceStatus;
  metrics: DeviceMetrics | null;
  lastSeenAt: string | null;
  registeredAt: string;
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
}

export interface DeviceRegistrationResponse {
  deviceId: string;
  deviceSecret: string;
  hotelId: string;
  hotelName: string;
}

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

/** Thresholds after which a heartbeat marks a TV as "warning". */
export const DEVICE_WARNING_THRESHOLDS = {
  temperatureC: 75,
  storageFreePercent: 10,
  memoryFreePercent: 5,
} as const;
