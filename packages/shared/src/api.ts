import type { PermissionKey } from './permissions.js';

export const API_PREFIX = '/api/v1';

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId?: string;
  };
}

export interface Paginated<T> {
  data: T[];
  meta: { page: number; pageSize: number; total: number; totalPages: number };
}

export interface ListQuery {
  page?: number;
  pageSize?: number;
  sort?: string;
  order?: 'asc' | 'desc';
  search?: string;
}

export type UserStatus = 'active' | 'disabled' | 'locked';

export interface RoleSummary {
  id: string;
  key: string;
  name: string;
}

export interface User {
  id: string;
  email: string;
  fullName: string;
  status: UserStatus;
  roles: RoleSummary[];
  /** True when the user may access every hotel; otherwise only `hotelIds`. */
  allHotels: boolean;
  hotelIds: string[];
  mustChangePassword: boolean;
  /** Signs in with an authenticator code as well as the password. */
  twoFactorEnabled: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CurrentUser extends User {
  permissions: PermissionKey[];
  /** Two-step sign-in is required (System settings) and this user has not set it up yet. */
  mustSetUpTwoFactor: boolean;
}

export interface Role {
  id: string;
  key: string;
  name: string;
  description: string;
  isSystem: boolean;
  permissions: PermissionKey[];
  userCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface Permission {
  key: PermissionKey;
  group: string;
  groupLabel: string;
  description: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface AuthTokens {
  accessToken: string;
  accessTokenExpiresAt: string;
}

export interface LoginResponse extends AuthTokens {
  user: CurrentUser;
}

export interface Session {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  current: boolean;
}

export type AuditOutcome = 'success' | 'failure';

export interface AuditLogEntry {
  id: string;
  occurredAt: string;
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  outcome: AuditOutcome;
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
  metadata: Record<string, unknown> | null;
}

export interface CreateUserRequest {
  email: string;
  fullName: string;
  password: string;
  roleIds: string[];
  mustChangePassword?: boolean;
  allHotels?: boolean;
  hotelIds?: string[];
}

export interface UpdateUserRequest {
  email?: string;
  fullName?: string;
  status?: Exclude<UserStatus, 'locked'>;
  roleIds?: string[];
  allHotels?: boolean;
  hotelIds?: string[];
}

export interface CreateRoleRequest {
  key: string;
  name: string;
  description?: string;
  permissions: PermissionKey[];
}

export type UpdateRoleRequest = Partial<Omit<CreateRoleRequest, 'key'>>;

export const PASSWORD_POLICY = {
  minLength: 12,
  maxLength: 128,
  description: 'At least 12 characters, with an uppercase letter, a lowercase letter and a digit',
} as const;

/** `minLength` is the platform's setting (System settings); 12 unless an administrator changed it. */
export function passwordPolicyErrors(password: string, minLength: number = PASSWORD_POLICY.minLength): string[] {
  const errors: string[] = [];
  if (password.length < minLength) errors.push(`Must be at least ${minLength} characters`);
  if (password.length > PASSWORD_POLICY.maxLength) errors.push(`Must be at most ${PASSWORD_POLICY.maxLength} characters`);
  if (!/[a-z]/.test(password)) errors.push('Must contain a lowercase letter');
  if (!/[A-Z]/.test(password)) errors.push('Must contain an uppercase letter');
  if (!/[0-9]/.test(password)) errors.push('Must contain a digit');
  return errors;
}
