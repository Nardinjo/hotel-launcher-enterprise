import type { ReactElement } from 'react';
import type { PermissionKey } from '@hle/shared';
import PeopleOutlined from '@mui/icons-material/PeopleOutlined';
import AdminPanelSettingsOutlined from '@mui/icons-material/AdminPanelSettingsOutlined';
import ReceiptLongOutlined from '@mui/icons-material/ReceiptLongOutlined';
import AccountCircleOutlined from '@mui/icons-material/AccountCircleOutlined';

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
    title: 'Administration',
    items: [
      { label: 'Users', path: '/admin/users', icon: <PeopleOutlined />, permissions: ['users.read'] },
      { label: 'Roles & permissions', path: '/admin/roles', icon: <AdminPanelSettingsOutlined />, permissions: ['roles.read'] },
      { label: 'Audit log', path: '/admin/audit', icon: <ReceiptLongOutlined />, permissions: ['audit.read'] },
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
