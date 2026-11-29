import { randomUUID } from 'node:crypto';
import {
  DEFAULT_THEME_SETTINGS,
  THEME_WALLPAPER_MAX,
  type CreateThemeRequest,
  type DeviceBranding,
  type Theme,
  type ThemeSettings,
  type ThemeVersion,
  type UpdateThemeRequest,
} from '@hle/shared';
import { db } from '../database/knex.js';
import { eventBus } from '../realtime/event-bus.js';
import { ThemeRepository, type ThemeListRow } from '../repositories/theme.repository.js';
import { isUniqueViolation } from '../utils/db-errors.js';
import { Errors } from '../utils/errors.js';
import { nowIso, parseJson, toIso, toIsoRequired } from '../utils/time.js';
import { auditService } from './audit.service.js';
import { canAccessHotel, type HotelScope } from './hotel-scope.js';
import { mediaService } from './media.service.js';
import type { Actor } from './user.service.js';

export const themeMediaPath = (themeId: string) => `/media/themes/${themeId}/`;

/** Reads stored settings, filling in anything added to ThemeSettings after they were saved. */
export function readSettings(raw: unknown): ThemeSettings {
  const stored = parseJson<Partial<ThemeSettings>>(raw) ?? {};
  return { ...DEFAULT_THEME_SETTINGS, ...stored, wallpapers: Array.isArray(stored.wallpapers) ? stored.wallpapers : [] };
}

const sameSettings = (a: ThemeSettings, b: ThemeSettings) => JSON.stringify(a) === JSON.stringify(b);

/** What a hotel's TVs render: its theme's published version, or the built-in look. */
export function resolveBranding(
  hotel: { accent_color: string } | null,
  published: { theme_id: string; version: number; settings: unknown } | undefined,
): DeviceBranding {
  const s = published ? readSettings(published.settings) : DEFAULT_THEME_SETTINGS;
  const { accentColor, wallpapers, ...rest } = s;
  return {
    ...rest,
    themeId: published?.theme_id ?? null,
    version: published?.version ?? null,
    accentColor: accentColor ?? hotel?.accent_color ?? '#2563EB',
    wallpaperUrls: published ? wallpapers.map((f) => `${themeMediaPath(published.theme_id)}${f}`) : [],
  };
}

export class ThemeService {
  constructor(private readonly themes = new ThemeRepository()) {}

  private toTheme(row: ThemeListRow, hotels: { id: string; name: string }[], scope: HotelScope): Theme {
    const draft = readSettings(row.draft);
    const published = row.published_settings ? readSettings(row.published_settings) : null;
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      draft,
      published,
      publishedVersion: row.published_version,
      publishedAt: toIso(row.published_at),
      hasUnpublishedChanges: !published || !sameSettings(draft, published),
      mediaPath: themeMediaPath(row.id),
      hotels: hotels.filter((h) => canAccessHotel(scope, h.id)),
      updatedBy: row.updated_by_email,
      createdAt: toIsoRequired(row.created_at),
      updatedAt: toIsoRequired(row.updated_at),
    };
  }

  async list(scope: HotelScope): Promise<Theme[]> {
    const rows = await this.themes.list();
    const hotels = await this.themes.hotelsByTheme(rows.map((r) => r.id));
    return rows.map((r) => this.toTheme(r, hotels.get(r.id) ?? [], scope));
  }

  async get(scope: HotelScope, id: string): Promise<Theme> {
    const row = await this.themes.find(id);
    if (!row) throw Errors.notFound('Theme');
    return this.toTheme(row, (await this.themes.hotelsByTheme([id])).get(id) ?? [], scope);
  }

  /**
   * Loads a theme the actor may change. Themes are shared across hotels, so staff limited to some
   * hotels cannot change a theme that hotels outside their scope use.
   */
  private async editable(actor: Actor, id: string): Promise<{ row: ThemeListRow; hotels: { id: string; name: string }[] }> {
    const row = await this.themes.find(id);
    if (!row) throw Errors.notFound('Theme');
    const hotels = (await this.themes.hotelsByTheme([id])).get(id) ?? [];
    if (hotels.some((h) => !canAccessHotel(actor.hotelScope, h.id))) {
      throw Errors.forbidden('Hotels outside your access use this theme, so you cannot change it');
    }
    return { row, hotels };
  }

  private notify(hotelIds: string[]): void {
    for (const hotelId of hotelIds) eventBus.emit('device.config_changed', { hotelId });
  }

  private async assertNameFree(name: string, exceptId?: string): Promise<void> {
    const other = await this.themes.findByName(name);
    if (other && other.id !== exceptId) throw Errors.conflict('A theme with this name already exists');
  }

  async create(actor: Actor, input: CreateThemeRequest): Promise<Theme> {
    await this.assertNameFree(input.name);
    let draft: ThemeSettings = { ...DEFAULT_THEME_SETTINGS };
    const id = randomUUID();
    if (input.copyFromId) {
      const source = await this.themes.find(input.copyFromId);
      if (!source) throw Errors.validation([{ path: 'copyFromId', message: 'Theme to copy not found' }]);
      draft = readSettings(source.draft);
      await mediaService.copyThemeFiles(source.id, id, draft.wallpapers);
    }
    const now = nowIso();
    try {
      await db.transaction(async (trx) => {
        await new ThemeRepository(trx).insert({
          id, name: input.name, description: input.description ?? '', draft, published_version: null, published_at: null,
          updated_by: actor.ctx.actorId, created_at: now, updated_at: now,
        });
        await auditService.record(actor.ctx, { action: 'theme.create', entityType: 'theme', entityId: id, metadata: { name: input.name, copiedFrom: input.copyFromId ?? null } }, trx);
      });
    } catch (err) {
      await mediaService.removeThemeDir(id);
      if (isUniqueViolation(err)) throw Errors.conflict('A theme with this name already exists');
      throw err;
    }
    return this.get(actor.hotelScope, id);
  }

  async update(actor: Actor, id: string, input: UpdateThemeRequest): Promise<Theme> {
    const { row } = await this.editable(actor, id);
    if (input.name !== undefined && input.name !== row.name) await this.assertNameFree(input.name, id);
    const current = readSettings(row.draft);
    const draft: ThemeSettings = { ...current, ...input.draft };
    if (input.draft?.wallpapers) {
      // The list can be reordered or shortened here; new wallpapers are added by uploading them.
      const unknown = input.draft.wallpapers.filter((f) => !current.wallpapers.includes(f));
      if (unknown.length || new Set(input.draft.wallpapers).size !== input.draft.wallpapers.length) {
        throw Errors.validation([{ path: 'draft.wallpapers', message: 'Wallpapers can only be reordered or removed; upload new ones' }]);
      }
    }
    const patch: Record<string, unknown> = {};
    const changes: string[] = [];
    if (input.name !== undefined && input.name !== row.name) { patch.name = input.name; changes.push('name'); }
    if (input.description !== undefined && input.description !== row.description) { patch.description = input.description; changes.push('description'); }
    for (const key of Object.keys(draft) as (keyof ThemeSettings)[]) {
      if (JSON.stringify(draft[key]) !== JSON.stringify(current[key])) changes.push(`draft.${key}`);
    }
    if (!changes.length) return this.get(actor.hotelScope, id);
    try {
      await db.transaction(async (trx) => {
        await new ThemeRepository(trx).update(id, { ...patch, draft, updated_by: actor.ctx.actorId, updated_at: nowIso() });
        await auditService.record(actor.ctx, { action: 'theme.update', entityType: 'theme', entityId: id, metadata: { changes } }, trx);
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw Errors.conflict('A theme with this name already exists');
      throw err;
    }
    await this.removeUnreferenced(id, current.wallpapers.filter((f) => !draft.wallpapers.includes(f)));
    return this.get(actor.hotelScope, id);
  }

  async addWallpaper(actor: Actor, id: string, file: Buffer): Promise<Theme> {
    const { row } = await this.editable(actor, id);
    const draft = readSettings(row.draft);
    if (draft.wallpapers.length >= THEME_WALLPAPER_MAX) throw Errors.conflict(`A theme can have at most ${THEME_WALLPAPER_MAX} wallpapers`);
    const name = await mediaService.saveThemeWallpaper(id, file);
    if (draft.wallpapers.includes(name)) return this.get(actor.hotelScope, id);
    await db.transaction(async (trx) => {
      await new ThemeRepository(trx).update(id, { draft: { ...draft, wallpapers: [...draft.wallpapers, name] }, updated_by: actor.ctx.actorId, updated_at: nowIso() });
      await auditService.record(actor.ctx, { action: 'theme.wallpaper_add', entityType: 'theme', entityId: id, metadata: { file: name, bytes: file.length } }, trx);
    });
    return this.get(actor.hotelScope, id);
  }

  /** Deletes wallpaper files that neither the draft nor any published version uses any more. */
  private async removeUnreferenced(themeId: string, candidates: string[]): Promise<void> {
    if (!candidates.length) return;
    const used = await this.themes.referencedFiles(themeId);
    for (const f of candidates) if (!used.has(f)) await mediaService.removeThemeFile(themeId, f);
  }

  private async writeVersion(actor: Actor, id: string, settings: ThemeSettings, note: string, restoredFrom: number | null): Promise<number> {
    return db.transaction(async (trx) => {
      const repo = new ThemeRepository(trx);
      const version = (await repo.latestVersion(id)) + 1;
      const now = nowIso();
      await repo.addVersion({ id: randomUUID(), theme_id: id, version, settings, note, restored_from: restoredFrom, published_by: actor.ctx.actorId, published_at: now });
      await repo.update(id, { draft: settings, published_version: version, published_at: now, updated_by: actor.ctx.actorId, updated_at: now });
      await auditService.record(
        actor.ctx,
        { action: restoredFrom === null ? 'theme.publish' : 'theme.rollback', entityType: 'theme', entityId: id, metadata: { version, note, restoredFrom } },
        trx,
      );
      return version;
    });
  }

  /** Makes the draft live on every TV of the hotels using the theme. */
  async publish(actor: Actor, id: string, note: string): Promise<Theme> {
    const { row, hotels } = await this.editable(actor, id);
    const draft = readSettings(row.draft);
    if (row.published_settings && sameSettings(draft, readSettings(row.published_settings))) throw Errors.conflict('There are no changes to publish');
    try {
      await this.writeVersion(actor, id, draft, note, null);
    } catch (err) {
      if (isUniqueViolation(err)) throw Errors.conflict('Someone else published this theme at the same moment. Reload and try again.');
      throw err;
    }
    this.notify(hotels.map((h) => h.id));
    return this.get(actor.hotelScope, id);
  }

  /** Publishes an earlier version again, as a new version, and makes it the draft. */
  async restore(actor: Actor, id: string, version: number, note: string): Promise<Theme> {
    const { row, hotels } = await this.editable(actor, id);
    const old = await this.themes.version(id, version);
    if (!old) throw Errors.notFound('Theme version');
    if (row.published_version === version) throw Errors.conflict('This version is already live');
    const previousDraft = readSettings(row.draft);
    const settings = readSettings(old.settings);
    try {
      await this.writeVersion(actor, id, settings, note || `Restored version ${version}`, version);
    } catch (err) {
      if (isUniqueViolation(err)) throw Errors.conflict('Someone else published this theme at the same moment. Reload and try again.');
      throw err;
    }
    await this.removeUnreferenced(id, previousDraft.wallpapers);
    this.notify(hotels.map((h) => h.id));
    return this.get(actor.hotelScope, id);
  }

  /** Throws away unpublished edits. */
  async discard(actor: Actor, id: string): Promise<Theme> {
    const { row } = await this.editable(actor, id);
    if (!row.published_settings) throw Errors.conflict('This theme has never been published, so there is nothing to go back to');
    const draft = readSettings(row.draft);
    const published = readSettings(row.published_settings);
    if (sameSettings(draft, published)) return this.get(actor.hotelScope, id);
    await db.transaction(async (trx) => {
      await new ThemeRepository(trx).update(id, { draft: published, updated_by: actor.ctx.actorId, updated_at: nowIso() });
      await auditService.record(actor.ctx, { action: 'theme.discard', entityType: 'theme', entityId: id }, trx);
    });
    await this.removeUnreferenced(id, draft.wallpapers);
    return this.get(actor.hotelScope, id);
  }

  async versions(id: string): Promise<ThemeVersion[]> {
    if (!(await this.themes.find(id))) throw Errors.notFound('Theme');
    return (await this.themes.versions(id)).map((v) => ({
      version: v.version,
      settings: readSettings(v.settings),
      note: v.note,
      publishedBy: v.published_by_email,
      publishedAt: toIsoRequired(v.published_at),
      restoredFrom: v.restored_from,
    }));
  }

  /**
   * Sets which of the actor's hotels use the theme. Hotels outside the actor's access are left as
   * they are. Hotels taken off the theme go back to the built-in look.
   */
  async setHotels(actor: Actor, id: string, hotelIds: string[]): Promise<Theme> {
    const row = await this.themes.find(id);
    if (!row) throw Errors.notFound('Theme');
    const wanted = [...new Set(hotelIds)];
    if (wanted.length && row.published_version === null) throw Errors.conflict('Publish the theme before assigning it to hotels');
    const outside = wanted.filter((h) => !canAccessHotel(actor.hotelScope, h));
    if (outside.length) throw Errors.validation([{ path: 'hotelIds', message: 'One or more hotels do not exist or are outside your access' }]);
    const found = wanted.length ? ((await db('hotels').whereIn('id', wanted).select('id', 'theme_id')) as { id: string; theme_id: string | null }[]) : [];
    if (found.length !== wanted.length) throw Errors.validation([{ path: 'hotelIds', message: 'One or more hotels do not exist or are outside your access' }]);
    const current = ((await this.themes.hotelsByTheme([id])).get(id) ?? []).filter((h) => canAccessHotel(actor.hotelScope, h.id)).map((h) => h.id);
    const assign = found.filter((h) => h.theme_id !== id).map((h) => h.id);
    const unassign = current.filter((h) => !wanted.includes(h));
    if (!assign.length && !unassign.length) return this.get(actor.hotelScope, id);
    await db.transaction(async (trx) => {
      await new ThemeRepository(trx).setHotels(id, assign, unassign);
      await auditService.record(actor.ctx, { action: 'theme.assign', entityType: 'theme', entityId: id, metadata: { assigned: assign, unassigned: unassign } }, trx);
    });
    this.notify([...assign, ...unassign]);
    return this.get(actor.hotelScope, id);
  }

  async delete(actor: Actor, id: string): Promise<void> {
    const { row, hotels } = await this.editable(actor, id);
    if (hotels.length) throw Errors.conflict(`${hotels.length} ${hotels.length === 1 ? 'hotel uses' : 'hotels use'} this theme. Assign them another theme first.`, { hotels });
    await db.transaction(async (trx) => {
      await new ThemeRepository(trx).delete(id);
      await auditService.record(actor.ctx, { action: 'theme.delete', entityType: 'theme', entityId: id, metadata: { name: row.name } }, trx);
    });
    await mediaService.removeThemeDir(id);
  }
}

export const themeService = new ThemeService();
