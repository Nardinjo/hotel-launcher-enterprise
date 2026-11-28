import { db, type DbOrTrx } from '../database/knex.js';
import { Errors } from '../utils/errors.js';
import { canAccessHotel, type HotelScope } from './hotel-scope.js';

export interface HotelRef {
  id: string;
  name: string;
}

/**
 * Shared resources a hotel picks one of (a brand theme, a channel lineup), stored as a column on
 * `hotels`. Handles the access rules: staff limited to some hotels only see and change their own.
 */
export class HotelAssignment {
  constructor(
    private readonly column: 'theme_id' | 'lineup_id',
    private readonly label: string,
  ) {}

  /** Hotels using each resource, by name. */
  async hotelsBy(ids: string[], conn: DbOrTrx = db): Promise<Map<string, HotelRef[]>> {
    const out = new Map<string, HotelRef[]>();
    if (!ids.length) return out;
    const rows = (await conn('hotels').whereIn(this.column, ids).orderBy('name').select('id', 'name', `${this.column} as ref`)) as (HotelRef & { ref: string })[];
    for (const r of rows) out.set(r.ref, [...(out.get(r.ref) ?? []), { id: r.id, name: r.name }]);
    return out;
  }

  async hotelsOf(id: string): Promise<HotelRef[]> {
    return (await this.hotelsBy([id])).get(id) ?? [];
  }

  /** Throws unless every hotel using the resource is within the actor's access; returns those hotels. */
  async assertEditable(scope: HotelScope, id: string): Promise<HotelRef[]> {
    const hotels = await this.hotelsOf(id);
    if (hotels.some((h) => !canAccessHotel(scope, h.id))) {
      throw Errors.forbidden(`Hotels outside your access use this ${this.label}, so you cannot change it`);
    }
    return hotels;
  }

  /**
   * Works out how to make exactly `hotelIds` (of the actor's hotels) use the resource. Hotels outside
   * the actor's access are left alone.
   */
  async plan(scope: HotelScope, id: string, hotelIds: string[]): Promise<{ assign: string[]; unassign: string[] }> {
    const wanted = [...new Set(hotelIds)];
    const invalid = () => Errors.validation([{ path: 'hotelIds', message: 'One or more hotels do not exist or are outside your access' }]);
    if (wanted.some((h) => !canAccessHotel(scope, h))) throw invalid();
    const found = wanted.length ? ((await db('hotels').whereIn('id', wanted).select('id', `${this.column} as ref`)) as { id: string; ref: string | null }[]) : [];
    if (found.length !== wanted.length) throw invalid();
    const current = (await this.hotelsOf(id)).filter((h) => canAccessHotel(scope, h.id)).map((h) => h.id);
    return { assign: found.filter((h) => h.ref !== id).map((h) => h.id), unassign: current.filter((h) => !wanted.includes(h)) };
  }

  async apply(conn: DbOrTrx, id: string, plan: { assign: string[]; unassign: string[] }): Promise<void> {
    if (plan.assign.length) await conn('hotels').whereIn('id', plan.assign).update({ [this.column]: id });
    if (plan.unassign.length) await conn('hotels').whereIn('id', plan.unassign).andWhere(this.column, id).update({ [this.column]: null });
  }

  /** Names of the given resources, for hotel lists. */
  static async names(table: 'themes' | 'channel_lineups', ids: (string | null)[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter((i): i is string => !!i))];
    if (!unique.length) return new Map();
    const rows = (await db(table).whereIn('id', unique).select('id', 'name')) as HotelRef[];
    return new Map(rows.map((r) => [r.id, r.name]));
  }
}

export const themeAssignment = new HotelAssignment('theme_id', 'theme');
export const lineupAssignment = new HotelAssignment('lineup_id', 'channel lineup');
