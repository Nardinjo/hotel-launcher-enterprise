import type { Knex } from 'knex';
import * as m20261128000001 from './20261128000001_auth_rbac_audit.js';
import * as m20261128000002 from './20261128000002_hotels_rooms_devices.js';
import * as m20261128000003 from './20261128000003_hotel_guest_experience.js';
import * as m20261128000006 from './20261128000006_remote_commands.js';
import * as m20261128000005 from './20261128000005_fleet_management.js';
import * as m20261128000007 from './20261128000007_branding.js';
import * as m20261128000008 from './20261128000008_iptv.js';
import * as m20261128000009 from './20261128000009_apps.js';
import * as m20261128000010 from './20261128000010_ota.js';
import * as m20261128000011 from './20261128000011_monitoring.js';
import * as m20261128000012 from './20261128000012_assist.js';
import * as m20261128000013 from './20261128000013_media.js';
import * as m20261129000014 from './20261129000014_messaging.js';
import * as m20261129000015 from './20261129000015_analytics.js';
import * as m20261129000016 from './20261129000016_administration.js';
import * as m20261129000017 from './20261129000017_security.js';
import * as m20261129000018 from './20261129000018_performance.js';
import * as m20261129000019 from './20261129000019_welcome_screen.js';
import * as m20261129000020 from './20261129000020_tv_pairing.js';
import * as m20261129000021 from './20261129000021_wake_up_alarms.js';
import * as m20261129000022 from './20261129000022_pending_public_ip.js';
import * as m20261202000023 from './20261202000023_ota_single_tv.js';
import * as m20261202000024 from './20261202000024_web_welcome_page.js';
import * as m20261128000004 from './20261128000004_room_stays.js';

interface Migration {
  up: (knex: Knex) => Promise<void>;
  down: (knex: Knex) => Promise<void>;
}

/** Ordered list of migrations. Append new migrations; never edit applied ones. */
const migrations: Record<string, Migration> = {
  '20261128000001_auth_rbac_audit': m20261128000001,
  '20261128000002_hotels_rooms_devices': m20261128000002,
  '20261128000003_hotel_guest_experience': m20261128000003,
  '20261128000004_room_stays': m20261128000004,
  '20261128000005_fleet_management': m20261128000005,
  '20261128000006_remote_commands': m20261128000006,
  '20261128000007_branding': m20261128000007,
  '20261128000008_iptv': m20261128000008,
  '20261128000009_apps': m20261128000009,
  '20261128000010_ota': m20261128000010,
  '20261128000011_monitoring': m20261128000011,
  '20261128000012_assist': m20261128000012,
  '20261128000013_media': m20261128000013,
  '20261129000014_messaging': m20261129000014,
  '20261129000015_analytics': m20261129000015,
  '20261129000016_administration': m20261129000016,
  '20261129000017_security': m20261129000017,
  '20261129000018_performance': m20261129000018,
  '20261129000019_welcome_screen': m20261129000019,
  '20261129000020_tv_pairing': m20261129000020,
  '20261129000021_wake_up_alarms': m20261129000021,
  '20261129000022_pending_public_ip': m20261129000022,
  '20261202000023_ota_single_tv': m20261202000023,
  '20261202000024_web_welcome_page': m20261202000024,
};

/** Bundled migration source so migrations work identically from tsx and compiled dist. */
export const migrationSource: Knex.MigrationSource<string> = {
  getMigrations: async () => Object.keys(migrations).sort(),
  getMigrationName: (name) => name,
  getMigration: async (name) => {
    const migration = migrations[name];
    if (!migration) throw new Error(`Unknown migration ${name}`);
    return migration;
  },
};
