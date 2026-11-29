import type { AuthTokens, CurrentUser } from './api.js';

/**
 * Phase 17: two-step sign-in with an authenticator app (TOTP, RFC 6238), recovery codes, the
 * tamper-evident audit log and the security overview.
 */

export const TOTP_DIGITS = 6;
export const TOTP_PERIOD_SECONDS = 30;
export const RECOVERY_CODE_COUNT = 10;
/** How long the second step of a sign-in may take. */
export const TWO_FACTOR_CHALLENGE_SECONDS = 300;
/** Recovery codes look like abcde-fghij (case and dash do not matter when typed). */
export const RECOVERY_CODE_PATTERN = /^[a-z2-7]{5}-?[a-z2-7]{5}$/i;
export const TOTP_CODE_PATTERN = /^\d{6}$/;

/** Returned by POST /auth/login instead of a session when the account has two-step sign-in. */
export interface TwoFactorChallenge {
  twoFactorRequired: true;
  challengeToken: string;
  expiresAt: string;
}

export type LoginResult = (AuthTokens & { user: CurrentUser; twoFactorRequired?: false }) | TwoFactorChallenge;

export const isTwoFactorChallenge = (r: LoginResult): r is TwoFactorChallenge => r.twoFactorRequired === true;

export interface TwoFactorStatus {
  enabled: boolean;
  enabledAt: string | null;
  recoveryCodesLeft: number;
  /** System settings require two-step sign-in for every user. */
  required: boolean;
}

export interface TwoFactorSetup {
  /** Base32 secret, for typing into an authenticator by hand. */
  secret: string;
  /** otpauth:// URL shown as a QR code. */
  otpauthUrl: string;
}

export interface RecoveryCodes {
  recoveryCodes: string[];
}

/** Normalises a typed code: digits for authenticator codes, lower case without the dash for recovery codes. */
export function normaliseSecondFactor(input: string): string {
  return input.replace(/[\s-]/g, '').toLowerCase();
}

// ---------------------------------------------------------------------------------------------
// Audit log integrity

export interface AuditIntegrity {
  /** Entries in the hash chain. */
  sealed: number;
  /** Entries written in the last few seconds and not yet chained. */
  pending: number;
  ok: boolean;
  /** The first entry whose hash does not match, when the chain is broken. */
  brokenAt: { seq: number; id: string; occurredAt: string; reason: 'changed' | 'missing_before' } | null;
  head: { seq: number; hash: string; occurredAt: string } | null;
  checkedAt: string;
}

// ---------------------------------------------------------------------------------------------
// Security overview

export type SecurityCheckStatus = 'ok' | 'warning' | 'problem';

export interface SecurityCheck {
  id: string;
  title: string;
  status: SecurityCheckStatus;
  detail: string;
}

export interface SecurityOverview {
  checks: SecurityCheck[];
  users: { active: number; withTwoFactor: number; locked: number; mustChangePassword: number; requireTwoFactor: boolean };
  signIns: { succeeded24h: number; failed24h: number; lockouts24h: number; topFailedIps: { ip: string; failures: number }[] };
  sessions: { active: number };
  apiKeys: { active: number; expiringIn30Days: number; neverExpire: number };
  encryption: { keyId: string; source: 'configured' | 'derived'; encrypted: number; plain: number; oldKey: number; unreadable: number };
  audit: AuditIntegrity;
}
