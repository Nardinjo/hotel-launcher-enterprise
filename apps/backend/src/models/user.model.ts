import type { RoleSummary, User, UserStatus } from '@hle/shared';
import { toIso, toIsoRequired } from '../utils/time.js';

export interface UserRow {
  id: string;
  email: string;
  full_name: string;
  password_hash: string;
  status: 'active' | 'disabled';
  must_change_password: boolean | number;
  all_hotels: boolean | number;
  failed_login_attempts: number;
  locked_until: string | Date | null;
  last_login_at: string | Date | null;
  password_changed_at: string | Date;
  totp_secret?: string | null;
  totp_pending_secret?: string | null;
  totp_enabled_at?: string | Date | null;
  totp_last_step?: number | string | null;
  created_at: string | Date;
  updated_at: string | Date;
}

export function effectiveStatus(row: Pick<UserRow, 'status' | 'locked_until'>, now = new Date()): UserStatus {
  if (row.status === 'disabled') return 'disabled';
  if (row.locked_until && new Date(row.locked_until).getTime() > now.getTime()) return 'locked';
  return 'active';
}

export function toUser(row: UserRow, roles: RoleSummary[], hotelIds: string[]): User {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    status: effectiveStatus(row),
    roles,
    allHotels: Boolean(row.all_hotels),
    hotelIds: Boolean(row.all_hotels) ? [] : hotelIds,
    mustChangePassword: Boolean(row.must_change_password),
    twoFactorEnabled: Boolean(row.totp_enabled_at),
    lastLoginAt: toIso(row.last_login_at),
    createdAt: toIsoRequired(row.created_at),
    updatedAt: toIsoRequired(row.updated_at),
  };
}
