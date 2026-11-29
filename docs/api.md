# REST API v1

Base path: `/api/v1`. JSON in and out. Authenticated endpoints take `Authorization: Bearer <accessToken>`.

## Conventions

**Errors** always have this shape, with a stable machine-readable `code`:

```json
{ "error": { "code": "VALIDATION_FAILED", "message": "Request validation failed", "details": [{ "path": "email", "message": "Invalid email address" }], "requestId": "…" } }
```

| Status | Codes |
| --- | --- |
| 400 | `BAD_REQUEST` |
| 401 | `UNAUTHORIZED`, `INVALID_CREDENTIALS`, `INVALID_TOKEN`, `TOKEN_EXPIRED`, `SESSION_REVOKED`, `SESSION_EXPIRED`, `ACCOUNT_DISABLED`, `ACCOUNT_INACTIVE`, `INVALID_REFRESH_TOKEN`, `REFRESH_RACE` |
| 403 | `FORBIDDEN` |
| 404 | `NOT_FOUND`, `ROUTE_NOT_FOUND` |
| 409 | `CONFLICT` |
| 413 | `PAYLOAD_TOO_LARGE` |
| 422 | `VALIDATION_FAILED` |
| 423 | `ACCOUNT_LOCKED` |
| 429 | `RATE_LIMITED` |
| 500 | `INTERNAL_ERROR` |

**Lists** accept `page` (1-based), `pageSize` (≤200), `sort`, `order` (`asc`/`desc`), `search` and resource filters, and return:

```json
{ "data": [ … ], "meta": { "page": 1, "pageSize": 25, "total": 120, "totalPages": 5 } }
```

Every response carries `X-Request-Id`.

## Health

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/health` | none | Liveness: `{ status, uptimeSeconds, startedAt, version }` |
| GET | `/health/ready` | none | Readiness with database latency; 503 when the database is down |

## Authentication

| Method | Path | Auth | Body / notes |
| --- | --- | --- | --- |
| POST | `/auth/login` | none | `{ email, password }` → `{ accessToken, accessTokenExpiresAt, user }`; sets `hle_rt` (HttpOnly) and `hle_csrf` cookies |
| POST | `/auth/refresh` | refresh cookie + `X-CSRF-Token` | Rotates the refresh token, returns a new access token and user |
| POST | `/auth/logout` | refresh cookie + `X-CSRF-Token` | Ends the session, clears cookies. 204 |
| POST | `/auth/logout-all` | bearer | Ends every session of the caller → `{ revoked }` |
| GET | `/auth/me` | bearer | Current user with `roles` and effective `permissions` |
| POST | `/auth/change-password` | bearer | `{ currentPassword, newPassword }`; signs out the caller's other sessions |
| GET | `/auth/sessions` | bearer | `{ data: Session[] }`, `current: true` marks this session |
| DELETE | `/auth/sessions/:id` | bearer | Ends one of the caller's sessions. 204 |

The `/auth/me`, `/auth/change-password`, `/auth/logout-all` and `/auth/sessions` endpoints stay available while a user must change their password; everything else answers 403 until they do.

## Users

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/users` | `users.read` | Filters: `search` (name/email), `status` (`active`/`locked`/`disabled`), `roleId`. Sort: `fullName`, `email`, `status`, `createdAt`, `lastLoginAt` |
| POST | `/users` | `users.create` | `{ email, fullName, password, roleIds[], mustChangePassword? }` (default `true`) |
| GET | `/users/:id` | `users.read` | |
| PATCH | `/users/:id` | `users.update` | Any of `{ email, fullName, status: active|disabled, roleIds }` |
| DELETE | `/users/:id` | `users.delete` | 204. Audit history is kept |
| POST | `/users/:id/reset-password` | `users.update` | `{ password, mustChangePassword? }`; revokes sessions, clears lockout. 204 |
| POST | `/users/:id/unlock` | `users.update` | Clears a lockout |
| POST | `/users/:id/revoke-sessions` | `users.update` | → `{ revoked }` |

Rules: no self-disable, self-delete or self-role-change; you can only assign roles whose permissions you hold; at least one active Super Administrator must remain.

## Roles and permissions

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/roles` | `roles.read` | `{ data: Role[] }` with `permissions` and `userCount` |
| POST | `/roles` | `roles.create` | `{ key, name, description?, permissions[] }`. `key`: `^[a-z][a-z0-9_]{1,63}$` |
| GET | `/roles/:id` | `roles.read` | |
| PATCH | `/roles/:id` | `roles.update` | Any of `{ name, description, permissions }`. Super Administrator permissions are fixed |
| DELETE | `/roles/:id` | `roles.delete` | Built-in roles and roles still assigned to users cannot be deleted |
| GET | `/permissions` | `roles.read` | Full catalog `{ key, group, groupLabel, description }` |

## Audit log

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/audit-logs` | `audit.read` | Filters: `search`, `action`, `outcome`, `actorId`, `entityType`, `entityId`, `from`, `to` (ISO 8601). Sort: `occurredAt` (default, desc), `action`, `actorEmail`, `outcome` |
| GET | `/audit-logs/actions` | `audit.read` | Distinct action names for filter pickers |
| GET | `/audit-logs/export` | `audit.read` + `audit.export` | Same filters plus `format=csv|json`; streamed download (max 100,000 rows) |

Recorded actions in Phase 1: `auth.login`, `auth.logout`, `auth.logout_all`, `auth.account_locked`, `auth.refresh_token_reuse`, `auth.password_change`, `auth.session_revoke`, `user.create`, `user.update`, `user.delete`, `user.password_reset`, `user.unlock`, `user.sessions_revoke`, `role.create`, `role.update`, `role.delete`, `audit.export`.

## Realtime (Socket.IO)

Path `/socket.io`. Namespace `/admin`, authenticated with `auth: { token: <accessToken> }`; failed handshakes carry `err.data.code`.

| Direction | Event | Payload |
| --- | --- | --- |
| client → server | `subscribe:audit` (ack) | requires `audit.read` → `{ ok, error? }` |
| server → client | `audit:created` | `AuditLogEntry` |
| server → client | `session:revoked` | `{ reason }`, then the socket is disconnected |

The `/device` namespace for TVs (`register`, `heartbeat`, `command`, `commandResult`, …) arrives with Phase 5.
