import type { Alert, AlertSeverity } from './fleet.js';

/** Conditions the server watches. Each has a threshold whose meaning is given by ALERT_RULE_META. */
export const ALERT_RULE_TYPES = ['device_offline', 'device_high_temperature', 'device_low_storage', 'device_low_memory', 'hotel_outage'] as const;
export type AlertRuleType = (typeof ALERT_RULE_TYPES)[number];

export const ALERT_SEVERITIES = ['info', 'warning', 'critical'] as const satisfies readonly AlertSeverity[];

export interface AlertRule {
  enabled: boolean;
  severity: AlertSeverity;
  threshold: number;
}

export type AlertRuleSet = Record<AlertRuleType, AlertRule>;

export const ALERT_RULE_DEFAULTS: AlertRuleSet = {
  device_offline: { enabled: true, severity: 'warning', threshold: 10 },
  device_high_temperature: { enabled: true, severity: 'warning', threshold: 75 },
  device_low_storage: { enabled: true, severity: 'warning', threshold: 10 },
  device_low_memory: { enabled: true, severity: 'warning', threshold: 5 },
  hotel_outage: { enabled: true, severity: 'critical', threshold: 30 },
};

export interface AlertRuleMeta {
  label: string;
  /** What the threshold measures, shown next to it. */
  unit: string;
  min: number;
  max: number;
  description: string;
}

export const ALERT_RULE_META: Record<AlertRuleType, AlertRuleMeta> = {
  device_offline: { label: 'TV offline', unit: 'minutes', min: 1, max: 1440, description: 'A TV has sent no heartbeat for this long.' },
  device_high_temperature: { label: 'High temperature', unit: '°C', min: 40, max: 120, description: 'The TV reports this temperature or more.' },
  device_low_storage: { label: 'Low storage', unit: '% free', min: 1, max: 50, description: 'Less free storage than this.' },
  device_low_memory: { label: 'Low memory', unit: '% free', min: 1, max: 50, description: 'Less free memory than this.' },
  hotel_outage: {
    label: 'Hotel outage',
    unit: '% of TVs offline',
    min: 5,
    max: 100,
    description: "At least this share of a hotel's TVs is offline (hotels with 3 or more TVs).",
  },
};

/** A hotel needs at least this many TVs for an outage alert, so one TV going off is not an outage. */
export const HOTEL_OUTAGE_MIN_DEVICES = 3;

export interface HotelAlertRules {
  hotelId: string;
  hotelName: string;
  /** Rules this hotel sets differently from the defaults. */
  overrides: Partial<AlertRuleSet>;
}

export interface MonitoringRules {
  defaults: AlertRuleSet;
  hotels: HotelAlertRules[];
}

// ---- Maintenance ----

export interface MaintenanceWindow {
  id: string;
  hotelId: string;
  hotelName: string;
  startsAt: string;
  endsAt: string;
  reason: string;
  createdBy: string | null;
  createdAt: string;
  /** Now within the window. */
  active: boolean;
}

export interface MaintenanceWindowInput {
  hotelId: string;
  startsAt: string;
  endsAt: string;
  reason: string;
}

/** Longest maintenance window, so a forgotten one does not silence a hotel for good. */
export const MAINTENANCE_MAX_DAYS = 14;

// ---- Notifications ----

export const NOTIFICATION_CHANNEL_KINDS = ['webhook', 'email'] as const;
export type NotificationChannelKind = (typeof NOTIFICATION_CHANNEL_KINDS)[number];

export interface NotificationChannel {
  id: string;
  name: string;
  kind: NotificationChannelKind;
  /** Webhook: the URL. */
  url: string | null;
  /** Webhook: the key for the X-HLE-Signature header. */
  secret: string | null;
  /** Email: the recipients. */
  emails: string[];
  minSeverity: AlertSeverity;
  /** Empty for every hotel. */
  hotels: { id: string; name: string }[];
  notifyResolved: boolean;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  lastDelivery: { status: NotificationDeliveryStatus; at: string; error: string | null } | null;
}

export interface NotificationChannelInput {
  name: string;
  kind: NotificationChannelKind;
  url?: string | null;
  emails?: string[];
  minSeverity: AlertSeverity;
  hotelIds: string[];
  notifyResolved: boolean;
  enabled: boolean;
}

export const NOTIFICATION_EVENTS = ['raised', 'resolved', 'test'] as const;
export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number];
export type NotificationDeliveryStatus = 'sent' | 'failed';

export interface NotificationDelivery {
  id: string;
  channelId: string;
  channelName: string;
  alertId: string | null;
  alertMessage: string | null;
  event: NotificationEvent;
  status: NotificationDeliveryStatus;
  attempts: number;
  error: string | null;
  createdAt: string;
}

/** What a webhook receives. `text` makes it readable in chat tools that accept incoming webhooks. */
export interface WebhookPayload {
  event: NotificationEvent;
  text: string;
  alert: Alert | null;
  sentAt: string;
}

export interface NotificationSettings {
  /** The server has SMTP_URL, so email channels can send. */
  emailConfigured: boolean;
}

// ---- Overview ----

export interface HotelHealth {
  hotelId: string;
  hotelName: string;
  total: number;
  online: number;
  warning: number;
  offline: number;
  activeAlerts: number;
  criticalAlerts: number;
  /** End of the maintenance window the hotel is in now, if any. */
  maintenanceUntil: string | null;
}

export interface AlertTypeStats {
  type: string;
  active: number;
  raised: number;
  /** Median minutes from raised to resolved, for alerts resolved in the period. */
  medianMinutesToResolve: number | null;
}

export interface MonitoringOverview {
  days: number;
  hotels: HotelHealth[];
  /** Alerts raised per day (UTC), oldest first. */
  trend: { day: string; info: number; warning: number; critical: number }[];
  byType: AlertTypeStats[];
  /** TVs with the most alerts in the period. */
  noisiestDevices: { deviceId: string; deviceName: string; hotelName: string | null; alerts: number }[];
  generatedAt: string;
}
