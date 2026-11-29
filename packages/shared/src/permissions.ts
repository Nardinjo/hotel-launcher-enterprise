/**
 * Canonical permission catalog. Every permission the platform checks is
 * declared here so the backend seeds exactly what the frontend gates on.
 */
export const PERMISSION_GROUPS = {
  users: {
    label: 'Users',
    permissions: {
      'users.read': 'View users',
      'users.create': 'Create users',
      'users.update': 'Edit users, reset passwords, revoke sessions',
      'users.delete': 'Delete users',
    },
  },
  roles: {
    label: 'Roles & permissions',
    permissions: {
      'roles.read': 'View roles and permissions',
      'roles.create': 'Create roles',
      'roles.update': 'Edit roles and their permissions',
      'roles.delete': 'Delete roles',
    },
  },
  audit: {
    label: 'Audit log',
    permissions: {
      'audit.read': 'View the audit log',
      'audit.export': 'Export the audit log',
    },
  },
  dashboard: {
    label: 'Dashboard',
    permissions: { 'dashboard.read': 'View the dashboard' },
  },
  hotels: {
    label: 'Hotels',
    permissions: {
      'hotels.read': 'View hotels',
      'hotels.create': 'Create hotels',
      'hotels.update': 'Edit hotels',
      'hotels.delete': 'Delete hotels',
    },
  },
  rooms: {
    label: 'Rooms',
    permissions: {
      'rooms.read': 'View rooms',
      'rooms.create': 'Create and import rooms',
      'rooms.update': 'Edit rooms',
      'rooms.delete': 'Delete rooms',
    },
  },
  devices: {
    label: 'TV fleet',
    permissions: {
      'devices.read': 'View devices',
      'devices.update': 'Edit, group and assign devices',
      'devices.delete': 'Remove devices',
      'devices.command': 'Send standard remote commands',
      'devices.command.privileged': 'Destructive commands such as clearing app data',
    },
  },
  branding: {
    label: 'Branding',
    permissions: {
      'branding.read': 'View branding',
      'branding.manage': 'Edit branding',
      'branding.publish': 'Publish and roll back branding',
    },
  },
  iptv: {
    label: 'IPTV',
    permissions: { 'iptv.read': 'View channels and EPG', 'iptv.manage': 'Manage channels and EPG' },
  },
  apps: {
    label: 'Applications',
    permissions: { 'apps.read': 'View the app store', 'apps.manage': 'Upload, roll out and roll back apps' },
  },
  ota: {
    label: 'OTA updates',
    permissions: { 'ota.read': 'View OTA campaigns', 'ota.manage': 'Create and control OTA campaigns' },
  },
  monitoring: {
    label: 'Monitoring',
    permissions: { 'monitoring.read': 'View live monitoring and alerts', 'monitoring.manage': 'Acknowledge and configure alerts' },
  },
  remote: {
    label: 'Remote assistance',
    permissions: { 'remote.assist': 'See a TV screen, use its remote and collect its logs' },
  },
  media: {
    label: 'Media & signage',
    permissions: { 'media.read': 'View media', 'media.manage': 'Upload and schedule media' },
  },
  messages: {
    label: 'Messaging',
    permissions: {
      'messages.read': 'View messages',
      'messages.send': 'Send room and hotel messages',
      'messages.emergency': 'Send emergency broadcasts',
    },
  },
  analytics: {
    label: 'Analytics',
    permissions: { 'analytics.read': 'View analytics', 'analytics.export': 'Export reports' },
  },
  system: {
    label: 'Administration',
    permissions: {
      'settings.read': 'View system settings',
      'settings.manage': 'Change system settings',
      'apikeys.manage': 'Manage API keys',
      'backups.manage': 'Create and restore backups',
      'system.maintenance': 'Maintenance and license operations',
    },
  },
} as const;

type Groups = typeof PERMISSION_GROUPS;
export type PermissionKey = {
  [G in keyof Groups]: keyof Groups[G]['permissions'];
}[keyof Groups] & string;

export interface PermissionDefinition {
  key: PermissionKey;
  group: string;
  groupLabel: string;
  description: string;
}

export const PERMISSIONS: PermissionDefinition[] = Object.entries(PERMISSION_GROUPS).flatMap(
  ([group, def]) =>
    Object.entries(def.permissions).map(([key, description]) => ({
      key: key as PermissionKey,
      group,
      groupLabel: def.label,
      description: description as string,
    })),
);

export const ALL_PERMISSION_KEYS: PermissionKey[] = PERMISSIONS.map((p) => p.key);

export function isPermissionKey(value: string): value is PermissionKey {
  return (ALL_PERMISSION_KEYS as string[]).includes(value);
}

/** Built-in roles seeded on first run. System roles cannot be deleted or renamed. */
export const SYSTEM_ROLES = {
  super_admin: {
    name: 'Super Administrator',
    description: 'Full access to every hotel and every platform function',
    permissions: ALL_PERMISSION_KEYS,
  },
  hotel_admin: {
    name: 'Hotel Administrator',
    description: 'Manages hotels, rooms, TVs, content and staff users',
    permissions: ALL_PERMISSION_KEYS.filter(
      (k) => !['roles.create', 'roles.update', 'roles.delete', 'backups.manage', 'system.maintenance', 'apikeys.manage', 'devices.command.privileged'].includes(k),
    ),
  },
  technician: {
    name: 'Technician',
    description: 'Operates and troubleshoots the TV fleet',
    permissions: [
      'dashboard.read', 'hotels.read', 'rooms.read', 'rooms.update', 'devices.read', 'devices.update',
      'devices.command', 'devices.command.privileged', 'branding.read', 'iptv.read', 'apps.read',
      'ota.read', 'ota.manage', 'monitoring.read', 'monitoring.manage', 'remote.assist', 'media.read',
      'messages.read', 'analytics.read',
    ] as PermissionKey[],
  },
  front_desk: {
    name: 'Front Desk',
    description: 'Sends guest messages and views room and TV status',
    permissions: ['dashboard.read', 'hotels.read', 'rooms.read', 'rooms.update', 'devices.read', 'messages.read', 'messages.send'] as PermissionKey[],
  },
  viewer: {
    name: 'Read Only',
    description: 'Read-only access to operational data',
    permissions: ALL_PERMISSION_KEYS.filter((k) => k.endsWith('.read')),
  },
} as const satisfies Record<string, { name: string; description: string; permissions: readonly PermissionKey[] }>;

export type SystemRoleKey = keyof typeof SYSTEM_ROLES;
