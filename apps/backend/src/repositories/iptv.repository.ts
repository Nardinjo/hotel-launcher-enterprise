import { db, type DbOrTrx } from '../database/knex.js';

export interface LineupRow {
  id: string;
  name: string;
  description: string;
  version: number;
  updated_by: string | null;
  created_at: string | Date;
  updated_at: string | Date;
}

export interface LineupListRow extends LineupRow {
  updated_by_email: string | null;
  channel_count: number | string;
  enabled_count: number | string;
}

export interface ChannelRow {
  id: string;
  lineup_id: string;
  number: number;
  name: string;
  stream_url: string;
  logo_url: string | null;
  category: string;
  language: string | null;
  epg_id: string | null;
  enabled: boolean | number;
  created_at: string | Date;
  updated_at: string | Date;
}

export interface ProgrammeRow {
  lineup_id: string;
  epg_id: string;
  start_at: string;
  end_at: string;
  title: string;
  description: string;
  category: string;
}

export interface EpgImportRow {
  lineup_id: string;
  source_name: string;
  programmes: number;
  imported_at: string | Date;
}

export interface HotelLineupRow {
  id: string;
  version: number;
  channel_count: number | string;
  guide_imported_at: string | Date | null;
}

export class IptvRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  private lineups() {
    return this.conn('channel_lineups as l')
      .leftJoin('users as u', 'u.id', 'l.updated_by')
      .select(
        'l.*',
        'u.email as updated_by_email',
        this.conn('channels').count('*').whereRaw('channels.lineup_id = l.id').as('channel_count'),
        this.conn('channels').count('*').whereRaw('channels.lineup_id = l.id').andWhere('channels.enabled', true).as('enabled_count'),
      );
  }

  async listLineups(): Promise<LineupListRow[]> {
    return (await this.lineups().orderBy('l.name')) as LineupListRow[];
  }

  async findLineup(id: string): Promise<LineupListRow | undefined> {
    return (await this.lineups().where('l.id', id).first()) as LineupListRow | undefined;
  }

  async findLineupByName(name: string): Promise<LineupRow | undefined> {
    return (await this.conn('channel_lineups').whereRaw('LOWER(name) = ?', [name.toLowerCase()]).first()) as LineupRow | undefined;
  }

  async insertLineup(row: LineupRow): Promise<void> {
    await this.conn('channel_lineups').insert(row);
  }

  async updateLineup(id: string, patch: Partial<LineupRow>): Promise<void> {
    await this.conn('channel_lineups').where({ id }).update(patch);
  }

  /** Marks the lineup changed so TVs reload it. */
  async touch(id: string, actorId: string, at: string): Promise<void> {
    await this.conn('channel_lineups').where({ id }).update({ version: this.conn.raw('version + 1'), updated_by: actorId, updated_at: at });
  }

  async deleteLineup(id: string): Promise<void> {
    await this.conn('channel_lineups').where({ id }).delete();
  }

  async channels(lineupId: string, filter: { search?: string; enabledOnly?: boolean } = {}): Promise<ChannelRow[]> {
    const q = this.conn('channels').where({ lineup_id: lineupId });
    if (filter.enabledOnly) q.andWhere('enabled', true);
    if (filter.search) {
      const term = `%${filter.search.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      q.andWhere((w) => w.whereRaw("LOWER(name) LIKE ? ESCAPE '\\'", [term]).orWhereRaw("LOWER(category) LIKE ? ESCAPE '\\'", [term]).orWhereRaw("LOWER(COALESCE(epg_id, '')) LIKE ? ESCAPE '\\'", [term]));
    }
    return (await q.orderBy('number')) as ChannelRow[];
  }

  async findChannel(lineupId: string, id: string): Promise<ChannelRow | undefined> {
    return (await this.conn('channels').where({ lineup_id: lineupId, id }).first()) as ChannelRow | undefined;
  }

  async channelByNumber(lineupId: string, number: number): Promise<ChannelRow | undefined> {
    return (await this.conn('channels').where({ lineup_id: lineupId, number }).first()) as ChannelRow | undefined;
  }

  async insertChannels(rows: ChannelRow[]): Promise<void> {
    for (let i = 0; i < rows.length; i += 200) await this.conn('channels').insert(rows.slice(i, i + 200));
  }

  async updateChannel(id: string, patch: Partial<ChannelRow>): Promise<void> {
    await this.conn('channels').where({ id }).update(patch);
  }

  async deleteChannels(lineupId: string, ids: string[]): Promise<number> {
    let n = 0;
    for (let i = 0; i < ids.length; i += 500) n += await this.conn('channels').where({ lineup_id: lineupId }).whereIn('id', ids.slice(i, i + 500)).delete();
    return n;
  }

  async setEnabled(lineupId: string, ids: string[], enabled: boolean): Promise<number> {
    return this.conn('channels').where({ lineup_id: lineupId }).whereIn('id', ids).update({ enabled });
  }

  async replaceProgrammes(lineupId: string, rows: ProgrammeRow[]): Promise<void> {
    await this.conn('epg_programmes').where({ lineup_id: lineupId }).delete();
    for (let i = 0; i < rows.length; i += 400) await this.conn('epg_programmes').insert(rows.slice(i, i + 400));
  }

  async programmes(lineupId: string, epgIds: string[], from: string, to: string): Promise<ProgrammeRow[]> {
    if (!epgIds.length) return [];
    return (await this.conn('epg_programmes')
      .where({ lineup_id: lineupId })
      .whereIn('epg_id', epgIds)
      .andWhere('end_at', '>', from)
      .andWhere('start_at', '<', to)
      .orderBy(['epg_id', 'start_at'])
      .select('lineup_id', 'epg_id', 'start_at', 'end_at', 'title', 'description', 'category')) as ProgrammeRow[];
  }

  async epgImport(lineupId: string): Promise<EpgImportRow | undefined> {
    return (await this.conn('epg_imports').where({ lineup_id: lineupId }).first()) as EpgImportRow | undefined;
  }

  async epgImports(lineupIds: string[]): Promise<Map<string, EpgImportRow>> {
    if (!lineupIds.length) return new Map();
    const rows = (await this.conn('epg_imports').whereIn('lineup_id', lineupIds)) as EpgImportRow[];
    return new Map(rows.map((r) => [r.lineup_id, r]));
  }

  async saveEpgImport(row: EpgImportRow): Promise<void> {
    await this.conn('epg_imports').where({ lineup_id: row.lineup_id }).delete();
    await this.conn('epg_imports').insert(row);
  }

  /** Stored programme range and how many of the lineup's channels have programmes. */
  async epgCoverage(lineupIds: string[]): Promise<Map<string, { from: string | Date | null; to: string | Date | null; count: number; channels: number }>> {
    const out = new Map<string, { from: string | Date | null; to: string | Date | null; count: number; channels: number }>();
    if (!lineupIds.length) return out;
    const ranges = (await this.conn('epg_programmes').whereIn('lineup_id', lineupIds).groupBy('lineup_id').select('lineup_id').min({ from: 'start_at' }).max({ to: 'end_at' }).count({ n: '*' })) as { lineup_id: string; from: string | Date | null; to: string | Date | null; n: number | string }[];
    const covered = (await this.conn('channels as c')
      .whereIn('c.lineup_id', lineupIds)
      .whereExists((s) => s.select(this.conn.raw('1')).from('epg_programmes as p').whereRaw('p.lineup_id = c.lineup_id').andWhereRaw('p.epg_id = c.epg_id'))
      .groupBy('c.lineup_id')
      .select('c.lineup_id')
      .count({ n: '*' })) as { lineup_id: string; n: number | string }[];
    const coveredBy = new Map(covered.map((c) => [c.lineup_id, Number(c.n)]));
    for (const r of ranges) out.set(r.lineup_id, { from: r.from, to: r.to, count: Number(r.n), channels: coveredBy.get(r.lineup_id) ?? 0 });
    return out;
  }

  async purgeProgrammes(before: string): Promise<number> {
    return this.conn('epg_programmes').where('end_at', '<', before).delete();
  }

  /** The lineup a hotel uses, with its version and enabled channel count. */
  async lineupForHotel(hotelId: string): Promise<HotelLineupRow | undefined> {
    return (await this.conn('hotels as h')
      .join('channel_lineups as l', 'l.id', 'h.lineup_id')
      .leftJoin('epg_imports as e', 'e.lineup_id', 'l.id')
      .where('h.id', hotelId)
      .select('l.id', 'l.version', 'e.imported_at as guide_imported_at', this.conn('channels').count('*').whereRaw('channels.lineup_id = l.id').andWhere('channels.enabled', true).as('channel_count'))
      .first()) as HotelLineupRow | undefined;
  }
}
