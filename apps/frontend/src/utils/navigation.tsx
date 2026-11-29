import type { ReactElement } from 'react';
import type { PermissionKey } from '@hle/shared';
import PeopleOutlined from '@mui/icons-material/PeopleOutlined';
import AdminPanelSettingsOutlined from '@mui/icons-material/AdminPanelSettingsOutlined';
import ReceiptLongOutlined from '@mui/icons-material/ReceiptLongOutlined';
import AccountCircleOutlined from '@mui/icons-material/AccountCircleOutlined';
import SpaceDashboardOutlined from '@mui/icons-material/SpaceDashboardOutlined';
import ApartmentOutlined from '@mui/icons-material/ApartmentOutlined';
import TvOutlined from '@mui/icons-material/TvOutlined';
import NotificationsActiveOutlined from '@mui/icons-material/NotificationsActiveOutlined';
import SettingsRemoteOutlined from '@mui/icons-material/SettingsRemoteOutlined';
import PaletteOutlined from '@mui/icons-material/PaletteOutlined';
import LiveTvOutlined from '@mui/icons-material/LiveTvOutlined';
import AppsOutlined from '@mui/icons-material/AppsOutlined';
import SystemUpdateOutlined from '@mui/icons-material/SystemUpdateOutlined';
import MonitorHeartOutlined from '@mui/icons-material/MonitorHeartOutlined';
import SupportAgentOutlined from '@mui/icons-material/SupportAgentOutlined';
import PermMediaOutlined from '@mui/icons-material/PermMediaOutlined';
import ForumOutlined from '@mui/icons-material/ForumOutlined';
import InsightsOutlined from '@mui/icons-material/InsightsOutlined';
import ShieldOutlined from '@mui/icons-material/ShieldOutlined';
import DnsOutlined from '@mui/icons-material/DnsOutlined';
import TuneOutlined from '@mui/icons-material/TuneOutlined';
import KeyOutlined from '@mui/icons-material/KeyOutlined';
import BackupOutlined from '@mui/icons-material/BackupOutlined';

export interface NavItem {
  label: string;
  path: string;
  icon: ReactElement;
  permissions: PermissionKey[];
}

export interface NavSection {
  title: string;
  items: NavItem[];
}

export const NAVIGATION: NavSection[] = [
  {
    title: 'Operations',
    items: [
      { label: 'Dashboard', path: '/dashboard', icon: <SpaceDashboardOutlined />, permissions: ['dashboard.read'] },
      { label: 'Hotels', path: '/fleet/hotels', icon: <ApartmentOutlined />, permissions: ['hotels.read'] },
      { label: 'TV fleet', path: '/fleet/devices', icon: <TvOutlined />, permissions: ['devices.read'] },
      { label: 'Remote commands', path: '/fleet/commands', icon: <SettingsRemoteOutlined />, permissions: ['devices.read'] },
      { label: 'Guest messages', path: '/messages', icon: <ForumOutlined />, permissions: ['messages.read'] },
      { label: 'Analytics', path: '/analytics', icon: <InsightsOutlined />, permissions: ['analytics.read'] },
      { label: 'Remote assistance', path: '/assist', icon: <SupportAgentOutlined />, permissions: ['remote.assist'] },
      { label: 'Monitoring', path: '/monitoring', icon: <MonitorHeartOutlined />, permissions: ['monitoring.read'] },
      { label: 'Alerts', path: '/fleet/alerts', icon: <NotificationsActiveOutlined />, permissions: ['monitoring.read'] },
      { label: 'Launcher updates', path: '/ota', icon: <SystemUpdateOutlined />, permissions: ['ota.read'] },
    ],
  },
  {
    title: 'Content',
    items: [
      { label: 'Branding', path: '/branding', icon: <PaletteOutlined />, permissions: ['branding.read'] },
      { label: 'TV channels', path: '/iptv', icon: <LiveTvOutlined />, permissions: ['iptv.read'] },
      { label: 'Apps', path: '/apps', icon: <AppsOutlined />, permissions: ['apps.read'] },
      { label: 'Media & signage', path: '/signage', icon: <PermMediaOutlined />, permissions: ['media.read'] },
    ],
  },
  {
    title: 'Administration',
    items: [
      { label: 'Users', path: '/admin/users', icon: <PeopleOutlined />, permissions: ['users.read'] },
      { label: 'Roles & permissions', path: '/admin/roles', icon: <AdminPanelSettingsOutlined />, permissions: ['roles.read'] },
      { label: 'Audit log', path: '/admin/audit', icon: <ReceiptLongOutlined />, permissions: ['audit.read'] },
      { label: 'System status', path: '/admin/system', icon: <DnsOutlined />, permissions: ['settings.read'] },
      { label: 'Security', path: '/admin/security', icon: <ShieldOutlined />, permissions: ['settings.read'] },
      { label: 'System settings', path: '/admin/settings', icon: <TuneOutlined />, permissions: ['settings.read'] },
      { label: 'API keys', path: '/admin/api-keys', icon: <KeyOutlined />, permissions: ['apikeys.manage'] },
      { label: 'Backups', path: '/admin/backups', icon: <BackupOutlined />, permissions: ['backups.manage'] },
    ],
  },
  {
    title: 'Account',
    items: [{ label: 'My account', path: '/account', icon: <AccountCircleOutlined />, permissions: [] }],
  },
];

/** First page the user may open, used as the landing page after sign-in. */
export function defaultPath(can: (...p: PermissionKey[]) => boolean): string {
  for (const section of NAVIGATION) for (const item of section.items) if (can(...item.permissions)) return item.path;
  return '/account';
}

/** The page a user was sent away from to sign in (see RequireAuth), if it was more than the home page. */
export function returnPath(state: unknown): string | null {
  const from = (state as { from?: unknown } | null)?.from;
  return typeof from === 'string' && from.startsWith('/') && from !== '/' && !from.startsWith('/login') ? from : null;
}
