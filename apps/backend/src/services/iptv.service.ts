import { randomUUID } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import {
  CHANNEL_NUMBER_MAX,
  DEVICE_EPG_MAX_HOURS,
  EPG_DAYS_AHEAD,
  LINEUP_MAX_CHANNELS,
  XMLTV_MAX_BYTES,
  type Channel,
  type ChannelInput,
  type ChannelLineup,
  type CreateLineupRequest,
  type DeviceChannelList,
  type EpgImportResult,
  type Guide,
  type M3uImportMode,
  type M3uImportResult,
  type Programme,
} from '@hle/shared';
import { db, type DbOrTrx } from '../database/knex.js';
import { eventBus } from '../realtime/event-bus.js';
import { DeviceRepository } from '../repositories/device.repository.js';
import { IptvRepository, type ChannelRow, type LineupListRow, type ProgrammeRow } from '../repositories/iptv.repository.js';
import { isUniqueViolation } from '../utils/db-errors.js';
import { Errors } from '../utils/errors.js';
import { parseM3u, toM3u, type PlaylistChannel } from '../utils/m3u.js';
import { parseXmltv } from '../utils/xmltv.js';
import { nowIso, toIso, toIsoRequired } from '../utils/time.js';
import { auditService } from './audit.service.js';
import { lineupAssignment, type HotelRef } from './hotel-assignment.js';
import { canAccessHotel, type HotelScope } from './hotel-scope.js';
import type { Actor } from './user.service.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const toChannel = (r: ChannelRow): Channel => ({
  id: r.id,
  lineupId: r.lineup_id,
  number: Number(r.number),
  name: r.name,
  streamUrl: r.stream_url,
  logoUrl: r.logo_url,
  category: r.category,
  language: r.language,
  epgId: r.epg_id,
  enabled: !!r.enabled,
  createdAt: toIsoRequired(r.created_at),
  updatedAt: toIsoRequired(r.updated_at),
});

/** Programmes keyed by guide id, fanned out to every channel that uses that id. */
function programmesFor(channels: ChannelRow[], rows: ProgrammeRow[]): Programme[] {
  const byEpg = new Map<string, string[]>();
  for (const c of channels) if (c.epg_id) byEpg.set(c.epg_id, [...(byEpg.get(c.epg_id) ?? []), c.id]);
  return rows.flatMap((p) =>
    (byEpg.get(p.epg_id) ?? []).map((channelId) => ({
      channelId,
      title: p.title,
      description: p.description,
      category: p.category,
      start: toIsoRequired(p.start_at),
      end: toIsoRequired(p.end_at),
    })),
  );
}

const clip = (s: string, max: number) => (s.length > max ? s.slice(0, max) : s);

type ChannelPatch = Partial<ChannelInput>;

export class IptvService {
  constructor(private readonly repo = new IptvRepository()) {}

  private async toLineups(rows: LineupListRow[], scope: HotelScope): Promise<ChannelLineup[]> {
    const ids = rows.map((r) => r.id);
    const [hotels, imports, coverage] = await Promise.all([lineupAssignment.hotelsBy(ids), this.repo.epgImports(ids), this.repo.epgCoverage(ids)]);
    return rows.map((r) => {
      const imp = imports.get(r.id);
      const cov = coverage.get(r.id);
      return {
        id: r.id,
        name: r.name,
        description: r.description,
        version: Number(r.version),
        channelCount: Number(r.channel_count),
        enabledCount: Number(r.enabled_count),
        hotels: (hotels.get(r.id) ?? []).filter((h) => canAccessHotel(scope, h.id)),
        epg: imp
          ? {
              importedAt: toIsoRequired(imp.imported_at),
              sourceName: imp.source_name,
              programmes: cov?.count ?? 0,
              channelsWithGuide: cov?.channels ?? 0,
              from: toIso(cov?.from ?? null),
              to: toIso(cov?.to ?? null),
            }
          : null,
        updatedBy: r.updated_by_email,
        createdAt: toIsoRequired(r.created_at),
        updatedAt: toIsoRequired(r.updated_at),
      };
    });
  }

  async list(scope: HotelScope): Promise<ChannelLineup[]> {
    return this.toLineups(await this.repo.listLineups(), scope);
  }

  async get(scope: HotelScope, id: string): Promise<ChannelLineup> {
    const row = await this.repo.findLineup(id);
    if (!row) throw Errors.notFound('Channel lineup');
    return (await this.toLineups([row], scope))[0]!;
  }

  /** Lineups are shared across hotels; staff limited to some hotels cannot change one used outside them. */
  private async editable(actor: Actor, id: string): Promise<{ row: LineupListRow; hotels: HotelRef[] }> {
    const row = await this.repo.findLineup(id);
    if (!row) throw Errors.notFound('Channel lineup');
    return { row, hotels: await lineupAssignment.assertEditable(actor.hotelScope, id) };
  }

  private notify(hotels: (HotelRef | string)[]): void {
    for (const h of hotels) eventBus.emit('device.config_changed', { hotelId: typeof h === 'string' ? h : h.id });
  }

  private async assertNameFree(name: string, exceptId?: string): Promise<void> {
    const other = await this.repo.findLineupByName(name);
    if (other && other.id !== exceptId) throw Errors.conflict('A channel lineup with this name already exists');
  }

  /**
   * Runs a change to a lineup's channels in one transaction, bumps the lineup version so TVs reload,
   * records it in the audit log and tells the hotels' TVs.
   */
  private async change<T>(actor: Actor, id: string, action: string, work: (repo: IptvRepository, trx: DbOrTrx) => Promise<{ result: T; metadata: Record<string, unknown> } | null>): Promise<T | null> {
    const { hotels } = await this.editable(actor, id);
    let out: T | null = null;
    try {
      await db.transaction(async (trx) => {
        const repo = new IptvRepository(trx);
        const done = await work(repo, trx);
        if (!done) return;
        out = done.result;
        await repo.touch(id, actor.ctx.actorId, nowIso());
        await auditService.record(actor.ctx, { action, entityType: 'channel_lineup', entityId: id, metadata: done.metadata }, trx);
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw Errors.conflict('That channel number is already in use in this lineup');
      throw err;
    }
    if (out !== null) this.notify(hotels);
    return out;
  }

  async create(actor: Actor, input: CreateLineupRequest): Promise<ChannelLineup> {
    await this.assertNameFree(input.name);
    const source = input.copyFromId ? await this.repo.findLineup(input.copyFromId) : undefined;
    if (input.copyFromId && !source) throw Errors.validation([{ path: 'copyFromId', message: 'Lineup to copy not found' }]);
    const id = randomUUID();
    const now = nowIso();
    try {
      await db.transaction(async (trx) => {
        const repo = new IptvRepository(trx);
        await repo.insertLineup({ id, name: input.name, description: input.description ?? '', version: 1, updated_by: actor.ctx.actorId, created_at: now, updated_at: now });
        if (source) {
          const channels = await repo.channels(source.id);
          await repo.insertChannels(channels.map((c) => ({ ...c, id: randomUUID(), lineup_id: id, created_at: now, updated_at: now })));
        }
        await auditService.record(actor.ctx, { action: 'iptv.lineup_create', entityType: 'channel_lineup', entityId: id, metadata: { name: input.name, copiedFrom: source?.id ?? null } }, trx);
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw Errors.conflict('A channel lineup with this name already exists');
      throw err;
    }
    return this.get(actor.hotelScope, id);
  }

  async update(actor: Actor, id: string, input: { name?: string; description?: string }): Promise<ChannelLineup> {
    const { row } = await this.editable(actor, id);
    const patch: { name?: string; description?: string } = {};
    if (input.name !== undefined && input.name !== row.name) {
      await this.assertNameFree(input.name, id);
      patch.name = input.name;
    }
    if (input.description !== undefined && input.description !== row.description) patch.description = input.description;
    if (!Object.keys(patch).length) return this.get(actor.hotelScope, id);
    try {
      await db.transaction(async (trx) => {
        await new IptvRepository(trx).updateLineup(id, { ...patch, updated_by: actor.ctx.actorId, updated_at: nowIso() });
        await auditService.record(actor.ctx, { action: 'iptv.lineup_update', entityType: 'channel_lineup', entityId: id, metadata: { changes: Object.keys(patch) } }, trx);
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw Errors.conflict('A channel lineup with this name already exists');
      throw err;
    }
    return this.get(actor.hotelScope, id);
  }

  async delete(actor: Actor, id: string): Promise<void> {
    const { row, hotels } = await this.editable(actor, id);
    if (hotels.length) throw Errors.conflict(`${hotels.length} ${hotels.length === 1 ? 'hotel uses' : 'hotels use'} this lineup. Assign them another lineup first.`, { hotels });
    await db.transaction(async (trx) => {
      await new IptvRepository(trx).deleteLineup(id);
      await auditService.record(actor.ctx, { action: 'iptv.lineup_delete', entityType: 'channel_lineup', entityId: id, metadata: { name: row.name } }, trx);
    });
  }

  /** Sets which of the actor's hotels use the lineup; hotels taken off it lose live TV. */
  async setHotels(actor: Actor, id: string, hotelIds: string[]): Promise<ChannelLineup> {
    if (!(await this.repo.findLineup(id))) throw Errors.notFound('Channel lineup');
    const plan = await lineupAssignment.plan(actor.hotelScope, id, hotelIds);
    if (!plan.assign.length && !plan.unassign.length) return this.get(actor.hotelScope, id);
    await db.transaction(async (trx) => {
      await lineupAssignment.apply(trx, id, plan);
      await auditService.record(actor.ctx, { action: 'iptv.assign', entityType: 'channel_lineup', entityId: id, metadata: { assigned: plan.assign, unassigned: plan.unassign } }, trx);
    });
    this.notify([...plan.assign, ...plan.unassign]);
    return this.get(actor.hotelScope, id);
  }

  async channels(id: string, search?: string): Promise<Channel[]> {
    if (!(await this.repo.findLineup(id))) throw Errors.notFound('Channel lineup');
    return (await this.repo.channels(id, { search })).map(toChannel);
  }

  private async assertNumberFree(repo: IptvRepository, lineupId: string, number: number, exceptId?: string): Promise<void> {
    const other = await repo.channelByNumber(lineupId, number);
    if (other && other.id !== exceptId) throw Errors.conflict(`Channel ${number} is already ${other.name}`);
  }

  async addChannel(actor: Actor, lineupId: string, input: ChannelInput): Promise<Channel> {
    const id = randomUUID();
    await this.change(actor, lineupId, 'iptv.channel_create', async (repo) => {
      if ((await repo.channels(lineupId)).length >= LINEUP_MAX_CHANNELS) throw Errors.conflict(`A lineup can have at most ${LINEUP_MAX_CHANNELS} channels`);
      await this.assertNumberFree(repo, lineupId, input.number);
      const now = nowIso();
      await repo.insertChannels([
        {
          id, lineup_id: lineupId, number: input.number, name: input.name, stream_url: input.streamUrl, logo_url: input.logoUrl ?? null,
          category: input.category ?? '', language: input.language ?? null, epg_id: input.epgId ?? null, enabled: input.enabled ?? true,
          created_at: now, updated_at: now,
        },
      ]);
      return { result: true, metadata: { channelId: id, number: input.number, name: input.name } };
    });
    return toChannel((await this.repo.findChannel(lineupId, id))!);
  }

  async updateChannel(actor: Actor, lineupId: string, channelId: string, input: ChannelPatch): Promise<Channel> {
    await this.change(actor, lineupId, 'iptv.channel_update', async (repo) => {
      const current = await repo.findChannel(lineupId, channelId);
      if (!current) throw Errors.notFound('Channel');
      const patch: Partial<ChannelRow> = {};
      const set = <K extends keyof ChannelRow>(k: K, v: ChannelRow[K] | undefined) => {
        if (v !== undefined && v !== current[k] && !(k === 'enabled' && !!v === !!current.enabled)) patch[k] = v;
      };
      set('number', input.number);
      set('name', input.name);
      set('stream_url', input.streamUrl);
      set('logo_url', input.logoUrl);
      set('category', input.category);
      set('language', input.language);
      set('epg_id', input.epgId);
      set('enabled', input.enabled);
      const changes = Object.keys(patch);
      if (!changes.length) return null;
      if (patch.number !== undefined) await this.assertNumberFree(repo, lineupId, patch.number, channelId);
      await repo.updateChannel(channelId, { ...patch, updated_at: nowIso() });
      return { result: true, metadata: { channelId, number: patch.number ?? current.number, name: current.name, changes } };
    });
    const row = await this.repo.findChannel(lineupId, channelId);
    if (!row) throw Errors.notFound('Channel');
    return toChannel(row);
  }

  async deleteChannels(actor: Actor, lineupId: string, ids: string[]): Promise<number> {
    return (
      (await this.change(actor, lineupId, 'iptv.channel_delete', async (repo) => {
        const removed = await repo.deleteChannels(lineupId, ids);
        return removed ? { result: removed, metadata: { removed, channelIds: ids } } : null;
      })) ?? 0
    );
  }

  async setEnabled(actor: Actor, lineupId: string, ids: string[], enabled: boolean): Promise<number> {
    return (
      (await this.change(actor, lineupId, enabled ? 'iptv.channel_enable' : 'iptv.channel_disable', async (repo) => {
        const n = await repo.setEnabled(lineupId, ids, enabled);
        return n ? { result: n, metadata: { channels: n, channelIds: ids } } : null;
      })) ?? 0
    );
  }

  /**
   * Imports an M3U playlist. Channels already in the lineup are matched by stream address, then
   * guide id, then name, and updated in place, so their ids (and guests' last channel) survive.
   * Playlist numbers (tvg-chno) are kept where free; the rest get the next free numbers.
   */
  async importM3u(actor: Actor, lineupId: string, text: string, mode: M3uImportMode, dryRun: boolean): Promise<M3uImportResult> {
    const { channels: entries, errors } = parseM3u(text);
    if (!entries.length) throw Errors.validation([{ path: 'playlist', message: errors[0]?.message ?? 'The playlist has no usable channels' }]);
    await this.editable(actor, lineupId);
    const existing = await this.repo.channels(lineupId);

    const free = new Set(existing);
    const take = (match: (c: ChannelRow) => boolean) => {
      for (const c of free) if (match(c)) { free.delete(c); return c; }
      return undefined;
    };
    const lower = (s: string | null) => (s ?? '').trim().toLowerCase();
    // Exact stream address first across the whole playlist, so a renamed channel is not matched by name to another one.
    const matched = new Map<PlaylistChannel, ChannelRow>();
    for (const e of entries) { const c = take((x) => x.stream_url === e.streamUrl); if (c) matched.set(e, c); }
    for (const e of entries) if (!matched.has(e) && e.epgId) { const c = take((x) => x.epg_id === e.epgId); if (c) matched.set(e, c); }
    for (const e of entries) if (!matched.has(e)) { const c = take((x) => lower(x.name) === lower(e.name)); if (c) matched.set(e, c); }

    const kept = mode === 'merge' ? [...free] : [];
    const removed = mode === 'replace' ? [...free] : [];
    if (kept.length + entries.length > LINEUP_MAX_CHANNELS) {
      throw Errors.validation([{ path: 'playlist', message: `A lineup can have at most ${LINEUP_MAX_CHANNELS} channels; this import would make ${kept.length + entries.length}` }]);
    }

    const taken = new Set(kept.map((c) => Number(c.number)));
    const numbers = new Map<PlaylistChannel, number>();
    const pending: PlaylistChannel[] = [];
    for (const e of entries) {
      const want = e.number ?? (matched.has(e) ? Number(matched.get(e)!.number) : null);
      if (want !== null && !taken.has(want)) { taken.add(want); numbers.set(e, want); } else pending.push(e);
    }
    let next = Math.max(0, ...taken) + 1;
    for (const e of pending) {
      while (taken.has(next)) next++;
      if (next > CHANNEL_NUMBER_MAX) throw Errors.validation([{ path: 'playlist', message: `Ran out of channel numbers (the highest is ${CHANNEL_NUMBER_MAX})` }]);
      taken.add(next);
      numbers.set(e, next);
    }

    const now = nowIso();
    const updates: { row: ChannelRow; patch: Partial<ChannelRow> }[] = [];
    const inserts: ChannelRow[] = [];
    for (const e of entries) {
      const fields = { number: numbers.get(e)!, name: e.name, stream_url: e.streamUrl, logo_url: e.logoUrl, category: e.category, language: e.language, epg_id: e.epgId };
      const row = matched.get(e);
      if (!row) {
        inserts.push({ id: randomUUID(), lineup_id: lineupId, ...fields, enabled: true, created_at: now, updated_at: now });
        continue;
      }
      const patch: Partial<ChannelRow> = {};
      for (const [k, v] of Object.entries(fields) as [keyof typeof fields, string | number | null][]) {
        if ((k === 'number' ? Number(row.number) : row[k]) !== v) (patch as Record<string, unknown>)[k] = v;
      }
      if (Object.keys(patch).length) updates.push({ row, patch });
    }

    const result: M3uImportResult = {
      dryRun, applied: false, channels: entries.length, created: inserts.length, updated: updates.length, removed: removed.length, renumbered: pending.length, errors,
    };
    if (dryRun || (!inserts.length && !updates.length && !removed.length)) return result;

    await this.change(actor, lineupId, 'iptv.m3u_import', async (repo) => {
      await repo.deleteChannels(lineupId, removed.map((c) => c.id));
      // Park renumbered channels on negative numbers first so swaps do not hit the unique index.
      const moving = updates.filter((u) => u.patch.number !== undefined);
      for (const [i, u] of moving.entries()) await repo.updateChannel(u.row.id, { number: -(i + 1) });
      for (const u of updates) await repo.updateChannel(u.row.id, { ...u.patch, updated_at: now });
      await repo.insertChannels(inserts);
      return { result: true, metadata: { mode, channels: entries.length, created: inserts.length, updated: updates.length, removed: removed.length, renumbered: pending.length, skipped: errors.length } };
    });
    return { ...result, applied: true };
  }

  async exportM3u(id: string): Promise<{ name: string; body: string }> {
    const row = await this.repo.findLineup(id);
    if (!row) throw Errors.notFound('Channel lineup');
    const channels = (await this.repo.channels(id)).map(toChannel);
    return { name: row.name, body: toM3u(channels) };
  }

  /**
   * Replaces the lineup's programme guide from an XMLTV file (plain or gzipped). Only programmes of
   * channels in the lineup, from a day ago to EPG_DAYS_AHEAD days ahead, are kept.
   */
  async importEpg(actor: Actor, lineupId: string, file: Buffer, sourceName: string): Promise<EpgImportResult> {
    await this.editable(actor, lineupId);
    let xml: string;
    try {
      xml = (file[0] === 0x1f && file[1] === 0x8b ? gunzipSync(file, { maxOutputLength: XMLTV_MAX_BYTES }) : file).toString('utf8');
    } catch {
      throw Errors.validation([{ path: 'guide', message: `The file could not be unpacked, or it is larger than ${XMLTV_MAX_BYTES / 1024 / 1024} MB unpacked` }]);
    }
    const channels = await this.repo.channels(lineupId);
    const epgIds = new Set(channels.map((c) => c.epg_id).filter((e): e is string => !!e));
    if (!epgIds.size) throw Errors.validation([{ path: 'guide', message: 'No channel in this lineup has a guide id (tvg-id), so no programme can be matched' }]);

    const from = Date.now() - DAY;
    const to = Date.now() + EPG_DAYS_AHEAD * DAY;
    const rows: ProgrammeRow[] = [];
    const unmatched = new Set<string>();
    try {
      parseXmltv(xml, (p) => {
        if (!epgIds.has(p.epgId)) { unmatched.add(p.epgId); return; }
        if (p.end.getTime() <= from || p.start.getTime() >= to) return;
        rows.push({
          lineup_id: lineupId, epg_id: p.epgId, start_at: p.start.toISOString(), end_at: p.end.toISOString(),
          title: clip(p.title, 255), description: clip(p.description, 2000), category: clip(p.category, 120),
        });
      });
    } catch (err) {
      throw Errors.validation([{ path: 'guide', message: `This is not a valid XMLTV file: ${(err as Error).message.split('\n')[0]}` }]);
    }
    if (!rows.length) {
      throw Errors.validation([{ path: 'guide', message: unmatched.size ? "None of the guide's channels match the lineup's guide ids" : 'The guide has no programmes for the coming days' }]);
    }

    const now = nowIso();
    await db.transaction(async (trx) => {
      const repo = new IptvRepository(trx);
      await repo.replaceProgrammes(lineupId, rows);
      await repo.saveEpgImport({ lineup_id: lineupId, source_name: clip(sourceName, 255), programmes: rows.length, imported_at: now });
      await auditService.record(actor.ctx, { action: 'iptv.epg_import', entityType: 'channel_lineup', entityId: lineupId, metadata: { source: sourceName, programmes: rows.length } }, trx);
    });
    this.notify(await lineupAssignment.hotelsOf(lineupId));

    const starts = rows.map((r) => r.start_at).sort();
    const ends = rows.map((r) => r.end_at).sort();
    return {
      programmes: rows.length,
      channelsWithGuide: channels.filter((c) => c.epg_id && rows.some((r) => r.epg_id === c.epg_id)).length,
      unmatchedEpgIds: [...unmatched].sort().slice(0, 100),
      from: starts[0] ?? null,
      to: ends[ends.length - 1] ?? null,
    };
  }

  private async guideFor(lineupId: string, channels: ChannelRow[], from: Date, hours: number): Promise<Guide> {
    const to = new Date(from.getTime() + hours * HOUR);
    const epgIds = [...new Set(channels.map((c) => c.epg_id).filter((e): e is string => !!e))];
    const rows = await this.repo.programmes(lineupId, epgIds, from.toISOString(), to.toISOString());
    return { lineupId, from: from.toISOString(), to: to.toISOString(), programmes: programmesFor(channels, rows) };
  }

  /** Programmes of every channel in the lineup, for the admin guide view. */
  async guide(id: string, from: Date, hours: number): Promise<Guide> {
    if (!(await this.repo.findLineup(id))) throw Errors.notFound('Channel lineup');
    return this.guideFor(id, await this.repo.channels(id), from, hours);
  }

  private async deviceLineup(deviceId: string) {
    const device = await new DeviceRepository().findById(deviceId);
    if (!device) throw Errors.notFound('Device');
    return device.hotel_id ? this.repo.lineupForHotel(device.hotel_id) : undefined;
  }

  /** The channels a TV shows: the enabled channels of its hotel's lineup, in number order. */
  async deviceChannels(deviceId: string): Promise<DeviceChannelList> {
    const lineup = await this.deviceLineup(deviceId);
    if (!lineup) return { lineupId: null, version: 0, channels: [] };
    const rows = await this.repo.channels(lineup.id, { enabledOnly: true });
    return {
      lineupId: lineup.id,
      version: Number(lineup.version),
      channels: rows.map((c) => ({ id: c.id, number: Number(c.number), name: c.name, streamUrl: c.stream_url, logoUrl: c.logo_url, category: c.category, language: c.language })),
    };
  }

  /** The guide for a TV's channels, from an hour ago. */
  async deviceGuide(deviceId: string, hours: number): Promise<Guide> {
    const lineup = await this.deviceLineup(deviceId);
    const from = new Date(Date.now() - HOUR);
    if (!lineup) return { lineupId: null, from: from.toISOString(), to: new Date(from.getTime() + hours * HOUR).toISOString(), programmes: [] };
    return this.guideFor(lineup.id, await this.repo.channels(lineup.id, { enabledOnly: true }), from, Math.min(hours, DEVICE_EPG_MAX_HOURS) + 1);
  }

  /** Removes programmes that ended more than a day ago. */
  async purgeProgrammes(): Promise<number> {
    return this.repo.purgeProgrammes(new Date(Date.now() - DAY).toISOString());
  }
}

export const iptvService = new IptvService();
