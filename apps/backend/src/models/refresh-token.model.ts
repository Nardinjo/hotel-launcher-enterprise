export interface RefreshTokenRow {
  id: string;
  user_id: string;
  family_id: string;
  token_hash: string;
  expires_at: string | Date;
  created_at: string | Date;
  last_used_at: string | Date;
  revoked_at: string | Date | null;
  revoked_reason: string | null;
  replaced_by_id: string | null;
  user_agent: string | null;
  ip_address: string | null;
}
