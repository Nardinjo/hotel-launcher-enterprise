import type { Knex } from 'knex';
import { Errors } from '../utils/errors.js';

/** Which hotels a principal may see and manage. */
export type HotelScope = { all: true } | { all: false; hotelIds: ReadonlySet<string> };

export const ALL_HOTELS: HotelScope = { all: true };

/** Restricts a query to the scope. Rows with a NULL hotel (e.g. unassigned TVs) are visible only to all-hotel users. */
export function applyHotelScope(qb: Knex.QueryBuilder, column: string, scope: HotelScope): Knex.QueryBuilder {
  if (scope.all) return qb;
  return qb.whereIn(column, [...scope.hotelIds]);
}

export function canAccessHotel(scope: HotelScope, hotelId: string | null): boolean {
  if (scope.all) return true;
  return hotelId !== null && scope.hotelIds.has(hotelId);
}

export function assertHotelAccess(scope: HotelScope, hotelId: string | null, entity = 'Hotel'): void {
  // Report "not found" rather than "forbidden" so scoped users can't probe for other hotels' ids.
  if (!canAccessHotel(scope, hotelId)) throw Errors.notFound(entity);
}

/** True when `inner` grants nothing beyond `outer`. */
export function scopeWithin(inner: HotelScope, outer: HotelScope): boolean {
  if (outer.all) return true;
  if (inner.all) return false;
  return [...inner.hotelIds].every((id) => outer.hotelIds.has(id));
}
