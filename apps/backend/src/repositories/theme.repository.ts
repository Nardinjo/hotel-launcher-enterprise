import { db, type DbOrTrx } from '../database/knex.js';

export interface ThemeRow {
  id: string;
  name: string;
  description: string;
  draft: unknown;
  published_version: number | null;
  published_at: string | Date | null;
  updated_by: string | null;
  created_at: string | Date;
  updated_at: string | Date;
}

export interface ThemeListRow extends ThemeRow {
  updated_by_email: string | null;
  published_settings: unknown;
}

export interface ThemeVersionRow {
  id: string;
  theme_id: string;
  version: number;
  settings: unknown;
  note: string;
  restored_from: number | null;
  published_by: string | null;
  published_at: string | Date;
}

export interface ThemeVersionListRow extends ThemeVersionRow {
  published_by_email: string | null;
}

export class ThemeRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  private base() {
    return this.conn('themes as t')
      .leftJoin('users as u', 'u.id', 't.updated_by')
      .leftJoin('theme_versions as v', (j) => j.on('v.theme_id', 't.id').andOn('v.version', 't.published_version'))
      .select('t.*', 'u.email as updated_by_email', 'v.settings as published_settings');
  }

  async list(): Promise<ThemeListRow[]> {
    return (await this.base().orderBy('t.name', 'asc')) as ThemeListRow[];
  }

  async find(id: string): Promise<ThemeListRow | undefined> {
    return (await this.base().where('t.id', id).first()) as ThemeListRow | undefined;
  }

  async findByName(name: string): Promise<ThemeRow | undefined> {
    return (await this.conn('themes').whereRaw('LOWER(name) = ?', [name.toLowerCase()]).first()) as ThemeRow | undefined;
  }

  async insert(row: ThemeRow): Promise<void> {
    await this.conn('themes').insert({ ...row, draft: JSON.stringify(row.draft) });
  }

  async update(id: string, patch: Partial<ThemeRow>): Promise<void> {
    const data: Record<string, unknown> = { ...patch };
    if (patch.draft !== undefined) data.draft = JSON.stringify(patch.draft);
    await this.conn('themes').where({ id }).update(data);
  }

  async delete(id: string): Promise<void> {
    await this.conn('themes').where({ id }).delete();
  }

  /** Hotels using each theme. */
  async hotelsByTheme(themeIds: string[]): Promise<Map<string, { id: string; name: string }[]>> {
    const out = new Map<string, { id: string; name: string }[]>();
    if (!themeIds.length) return out;
    const rows = (await this.conn('hotels').whereIn('theme_id', themeIds).orderBy('name').select('id', 'name', 'theme_id')) as { id: string; name: string; theme_id: string }[];
    for (const r of rows) out.set(r.theme_id, [...(out.get(r.theme_id) ?? []), { id: r.id, name: r.name }]);
    return out;
  }

  async setHotels(themeId: string, assign: string[], unassign: string[]): Promise<void> {
    if (assign.length) await this.conn('hotels').whereIn('id', assign).update({ theme_id: themeId });
    if (unassign.length) await this.conn('hotels').whereIn('id', unassign).andWhere('theme_id', themeId).update({ theme_id: null });
  }

  async addVersion(row: ThemeVersionRow): Promise<void> {
    await this.conn('theme_versions').insert({ ...row, settings: JSON.stringify(row.settings) });
  }

  async versions(themeId: string): Promise<ThemeVersionListRow[]> {
    return (await this.conn('theme_versions as v')
      .leftJoin('users as u', 'u.id', 'v.published_by')
      .where('v.theme_id', themeId)
      .orderBy('v.version', 'desc')
      .select('v.*', 'u.email as published_by_email')) as ThemeVersionListRow[];
  }

  async version(themeId: string, version: number): Promise<ThemeVersionRow | undefined> {
    return (await this.conn('theme_versions').where({ theme_id: themeId, version }).first()) as ThemeVersionRow | undefined;
  }

  async latestVersion(themeId: string): Promise<number> {
    const row = (await this.conn('theme_versions').where({ theme_id: themeId }).max({ v: 'version' }).first()) as { v: number | string | null } | undefined;
    return Number(row?.v ?? 0);
  }

  /** Published settings for a hotel's TVs, or undefined when the hotel has no published theme. */
  async publishedForHotel(hotelId: string): Promise<{ theme_id: string; version: number; settings: unknown } | undefined> {
    return (await this.conn('hotels as h')
      .join('themes as t', 't.id', 'h.theme_id')
      .join('theme_versions as v', (j) => j.on('v.theme_id', 't.id').andOn('v.version', 't.published_version'))
      .where('h.id', hotelId)
      .select('t.id as theme_id', 'v.version', 'v.settings')
      .first()) as { theme_id: string; version: number; settings: unknown } | undefined;
  }

  /** Every wallpaper file the theme still references, in its draft or any version. */
  async referencedFiles(themeId: string): Promise<Set<string>> {
    const theme = (await this.conn('themes').where({ id: themeId }).first('draft')) as { draft: unknown } | undefined;
    const versions = (await this.conn('theme_versions').where({ theme_id: themeId }).select('settings')) as { settings: unknown }[];
    const files = new Set<string>();
    for (const raw of [theme?.draft, ...versions.map((v) => v.settings)]) {
      const s = (typeof raw === 'string' ? JSON.parse(raw) : raw) as { wallpapers?: string[] } | null;
      for (const f of s?.wallpapers ?? []) files.add(f);
    }
    return files;
  }
}
