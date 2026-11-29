import { createHash, randomInt, randomUUID } from 'node:crypto';
import type { EnrollmentToken } from '@hle/shared';
import { toEnrollmentToken, type EnrollmentTokenRow } from '../models/fleet.model.js';
import { EnrollmentRepository } from '../repositories/enrollment.repository.js';
import { HotelRepository } from '../repositories/hotel.repository.js';
import { Errors } from '../utils/errors.js';
import { nowIso } from '../utils/time.js';
import { auditService } from './audit.service.js';
import { assertHotelAccess, type HotelScope } from './hotel-scope.js';
import type { Actor } from './user.service.js';

/** Crockford base32 without I, L, O, U: easy to type with a TV remote and hard to misread. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 10;

export function generateEnrollmentCode(): string {
  let raw = '';
  for (let i = 0; i < CODE_LENGTH; i++) raw += ALPHABET[randomInt(ALPHABET.length)];
  return `${raw.slice(0, 5)}-${raw.slice(5)}`;
}

/** Uppercases, strips separators and maps look-alike characters so "k7qx0-m2pa1" matches "K7QX0-M2PA1". */
export function normalizeEnrollmentCode(code: string): string {
  return code
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
}

export function hashEnrollmentCode(code: string): string {
  return createHash('sha256').update(normalizeEnrollmentCode(code)).digest('hex');
}

export interface CreateEnrollmentInput {
  label?: string;
  maxUses: number;
  expiresInHours: number;
}

export class EnrollmentService {
  constructor(
    private readonly tokens = new EnrollmentRepository(),
    private readonly hotels = new HotelRepository(),
  ) {}

  private async assertHotel(scope: HotelScope, hotelId: string): Promise<void> {
    if (!(await this.hotels.findById(hotelId))) throw Errors.notFound('Hotel');
    assertHotelAccess(scope, hotelId);
  }

  async list(scope: HotelScope, hotelId: string): Promise<EnrollmentToken[]> {
    await this.assertHotel(scope, hotelId);
    return (await this.tokens.listForHotel(hotelId)).map(toEnrollmentToken);
  }

  async create(actor: Actor, hotelId: string, input: CreateEnrollmentInput): Promise<EnrollmentToken> {
    await this.assertHotel(actor.hotelScope, hotelId);
    const code = generateEnrollmentCode();
    const now = new Date();
    const row: EnrollmentTokenRow = {
      id: randomUUID(),
      hotel_id: hotelId,
      token_hash: hashEnrollmentCode(code),
      label: input.label ?? '',
      max_uses: input.maxUses,
      use_count: 0,
      expires_at: new Date(now.getTime() + input.expiresInHours * 3_600_000).toISOString(),
      revoked_at: null,
      created_by: actor.ctx.actorId,
      created_at: now.toISOString(),
    };
    await this.tokens.insert(row);
    await auditService.record(actor.ctx, {
      action: 'enrollment_token.create',
      entityType: 'enrollment_token',
      entityId: row.id,
      metadata: { hotelId, label: row.label, maxUses: row.max_uses, expiresAt: row.expires_at },
    });
    return { ...toEnrollmentToken(row), code };
  }

  async revoke(actor: Actor, hotelId: string, tokenId: string): Promise<void> {
    await this.assertHotel(actor.hotelScope, hotelId);
    const row = await this.tokens.findById(tokenId);
    if (!row || row.hotel_id !== hotelId) throw Errors.notFound('Enrollment code');
    if (row.revoked_at) return;
    await this.tokens.revoke(tokenId, nowIso());
    await auditService.record(actor.ctx, { action: 'enrollment_token.revoke', entityType: 'enrollment_token', entityId: tokenId, metadata: { hotelId } });
  }
}

export const enrollmentService = new EnrollmentService();
