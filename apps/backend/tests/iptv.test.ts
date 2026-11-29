import { gzipSync } from 'node:zlib';
import request from 'supertest';
import type { Express } from 'express';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Channel, ChannelLineup, DeviceChannelList, DeviceConfig, DeviceRegistrationResponse, EpgImportResult, Guide, Hotel, M3uImportResult } from '@hle/shared';
import { parseM3u, toM3u } from '../src/utils/m3u.js';
import { parseXmltv, parseXmltvTime, type XmltvProgramme } from '../src/utils/xmltv.js';
import { ADMIN, auth, login, setupApp } from './helpers.js';

let app: Express;
let token: string;
let hotel: Hotel;
let tv: DeviceRegistrationResponse;

const api = () => request(app);
const base = '/api/v1/iptv/lineups';
const createLineup = (body: Record<string, unknown>) => api().post(base).set(auth(token)).send(body);
const channels = async (id: string) => (await api().get(`${base}/${id}/channels`).set(auth(token)).expect(200)).body as Channel[];
const importM3u = (id: string, text: string, fields: Record<string, string> = {}) => {
  let req = api().post(`${base}/${id}/import/m3u`).set(auth(token));
  for (const [k, v] of Object.entries(fields)) req = req.field(k, v);
  return req.attach('playlist', Buffer.from(text), { filename: 'list.m3u', contentType: 'audio/x-mpegurl' });
};
const deviceAuth = () => ({ Authorization: `Device ${tv.deviceId}:${tv.deviceSecret}` });
const tvConfig = async () => (await api().get('/api/v1/device/config').set(deviceAuth()).expect(200)).body as DeviceConfig;

const PLAYLIST = `#EXTM3U x-tvg-url="http://epg.example/guide.xml"
#EXTINF:-1 tvg-id="news.uk" tvg-chno="5" tvg-logo="https://logos.example/news.png" tvg-language="English" group-title="News",World News, Live
http://streams.example/news.m3u8
#EXTINF:-1 tvg-id="sport.uk" group-title="Sport",Sport One
#EXTVLCOPT:http-user-agent=Hotel
http://streams.example/sport.m3u8
#EXTINF:-1 tvg-id="film.de" tvg-chno="5" tvg-language="de",Kino
#EXTGRP:Movies
udp://@239.1.1.1:1234
#EXTINF:-1,Broken
ftp://nope.example/stream
#EXTINF:-1,No address
`;

const xmltvTime = (d: Date) => d.toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000';
const guideXml = (start: Date) => {
  const h = (n: number) => new Date(start.getTime() + n * 3_600_000);
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE tv SYSTEM "xmltv.dtd">
<tv generator-info-name="test">
  <channel id="news.uk"><display-name>World News</display-name></channel>
  <programme start="${xmltvTime(h(-1))}" stop="${xmltvTime(h(1))}" channel="news.uk"><title lang="en">Morning &amp; News</title><title lang="de">Nachrichten</title><desc lang="en"><![CDATA[Headlines <live>]]></desc><category>News</category></programme>
  <programme start="${xmltvTime(h(1))}" stop="${xmltvTime(h(2))}" channel="news.uk"><title>Business</title></programme>
  <programme start="${xmltvTime(h(0))}" channel="sport.uk"><title>Football</title></programme>
  <programme start="${xmltvTime(h(-72))}" stop="${xmltvTime(h(-71))}" channel="sport.uk"><title>Old match</title></programme>
  <programme start="${xmltvTime(h(0))}" stop="${xmltvTime(h(1))}" channel="other.fr"><title>Pas ici</title></programme>
</tv>`;
};

beforeAll(async () => {
  app = await setupApp();
  token = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
  hotel = (await api().post('/api/v1/hotels').set(auth(token)).send({ code: 'IPTV-A', name: 'IPTV Hotel', timezone: 'UTC' }).expect(201)).body as Hotel;
  const code = (await api().post(`/api/v1/hotels/${hotel.id}/enrollment-codes`).set(auth(token)).send({}).expect(201)).body.code as string;
  tv = (await api().post('/api/v1/devices/register').send({ enrollmentCode: code, hardwareId: 'iptv-tv-0001' }).expect(201)).body as DeviceRegistrationResponse;
});

describe('M3U and XMLTV parsing', () => {
  it('reads channels, attributes and reports bad entries', () => {
    const { channels: list, errors } = parseM3u(PLAYLIST);
    expect(list).toHaveLength(3);
    expect(list[0]).toMatchObject({ number: 5, name: 'World News, Live', epgId: 'news.uk', logoUrl: 'https://logos.example/news.png', language: 'en', category: 'News' });
    expect(list[1]).toMatchObject({ number: null, name: 'Sport One', streamUrl: 'http://streams.example/sport.m3u8' });
    expect(list[2]).toMatchObject({ number: 5, category: 'Movies', language: 'de', streamUrl: 'udp://@239.1.1.1:1234' });
    expect(errors.map((e) => e.line)).toEqual([10, 12]);
    expect(parseM3u('hello').errors[0]!.message).toMatch(/No #EXTINF/);
  });

  it('round-trips through toM3u', () => {
    const { channels: list } = parseM3u(PLAYLIST);
    const again = parseM3u(toM3u(list.map((c, i) => ({ ...c, number: i + 1 })))).channels;
    expect(again.map((c) => [c.number, c.name, c.streamUrl, c.epgId, c.category])).toEqual(list.map((c, i) => [i + 1, c.name, c.streamUrl, c.epgId, c.category]));
  });

  it('reads XMLTV times and programmes', () => {
    expect(parseXmltvTime('20261128183000 +0100')!.toISOString()).toBe('2026-11-28T17:30:00.000Z');
    expect(parseXmltvTime('202611281830')!.toISOString()).toBe('2026-11-28T18:30:00.000Z');
    expect(parseXmltvTime('yesterday')).toBeNull();
    const got: XmltvProgramme[] = [];
    parseXmltv(guideXml(new Date('2026-11-28T12:00:00Z')), (p) => got.push(p));
    expect(got).toHaveLength(5);
    expect(got[0]).toMatchObject({ epgId: 'news.uk', title: 'Morning & News', description: 'Headlines <live>', category: 'News' });
    // No stop time: one hour.
    expect(got[2]!.end.getTime() - got[2]!.start.getTime()).toBe(3_600_000);
    expect(() => parseXmltv('<tv><programme></tv>', () => undefined)).toThrow();
  });
});

describe('channel lineups', () => {
  let lineup: ChannelLineup;

  it('creates lineups and validates channels', async () => {
    expect((await createLineup({ name: '' })).status).toBe(422);
    lineup = (await createLineup({ name: 'IPTV main', description: 'Hotel channels' }).expect(201)).body as ChannelLineup;
    expect(lineup).toMatchObject({ version: 1, channelCount: 0, epg: null, hotels: [] });
    expect((await createLineup({ name: 'iptv MAIN' })).status).toBe(409);
    const add = (body: Record<string, unknown>) => api().post(`${base}/${lineup.id}/channels`).set(auth(token)).send(body);
    expect((await add({ number: 1, name: 'X', streamUrl: 'ftp://x' })).status).toBe(422);
    expect((await add({ number: 0, name: 'X', streamUrl: 'http://x/a' })).status).toBe(422);
    expect((await add({ number: 1, name: 'X', streamUrl: 'http://x/a', language: 'english' })).status).toBe(422);
    const c = (await add({ number: 1, name: 'Lobby cam', streamUrl: 'rtsp://10.0.0.5/lobby', language: 'EN', epgId: '' }).expect(201)).body as Channel;
    expect(c).toMatchObject({ number: 1, enabled: true, language: 'en', epgId: null, logoUrl: null });
    expect((await add({ number: 1, name: 'Other', streamUrl: 'http://x/b' })).status).toBe(409);
    const moved = (await api().patch(`${base}/${lineup.id}/channels/${c.id}`).set(auth(token)).send({ number: 99, enabled: false }).expect(200)).body as Channel;
    expect(moved).toMatchObject({ number: 99, enabled: false });
    const after = (await api().get(`${base}/${lineup.id}`).set(auth(token)).expect(200)).body as ChannelLineup;
    expect(after).toMatchObject({ version: 3, channelCount: 1, enabledCount: 0 });
  });

  it('imports playlists with a dry run, merge and replace', async () => {
    const dry = (await importM3u(lineup.id, PLAYLIST, { dryRun: 'true' }).expect(200)).body as M3uImportResult;
    expect(dry).toMatchObject({ dryRun: true, applied: false, channels: 3, created: 3, updated: 0, removed: 0, renumbered: 2 });
    expect(dry.errors).toHaveLength(2);
    expect(await channels(lineup.id)).toHaveLength(1);

    const merged = (await importM3u(lineup.id, PLAYLIST).expect(200)).body as M3uImportResult;
    expect(merged).toMatchObject({ applied: true, created: 3, removed: 0 });
    let list = await channels(lineup.id);
    // tvg-chno 5 kept by the first; the duplicate 5 and the unnumbered one follow the highest number.
    expect(list.map((c) => [c.number, c.name])).toEqual([[5, 'World News, Live'], [99, 'Lobby cam'], [100, 'Sport One'], [101, 'Kino']]);

    // Same playlist again: nothing changes, ids are kept.
    const again = (await importM3u(lineup.id, PLAYLIST).expect(200)).body as M3uImportResult;
    expect(again).toMatchObject({ applied: false, created: 0, updated: 0 });

    // Replace: matched by stream address and swapped numbers, the lobby camera goes.
    const ids = new Map(list.map((c) => [c.name, c.id]));
    const swapped = `#EXTM3U
#EXTINF:-1 tvg-id="sport.uk" tvg-chno="5",Sport One HD
http://streams.example/sport.m3u8
#EXTINF:-1 tvg-id="news.uk" tvg-chno="100",World News
http://streams.example/news.m3u8
`;
    const replaced = (await importM3u(lineup.id, swapped, { mode: 'replace' }).expect(200)).body as M3uImportResult;
    expect(replaced).toMatchObject({ applied: true, created: 0, updated: 2, removed: 2, renumbered: 0 });
    list = await channels(lineup.id);
    expect(list.map((c) => [c.number, c.name, c.id])).toEqual([[5, 'Sport One HD', ids.get('Sport One')], [100, 'World News', ids.get('World News, Live')]]);

    expect((await importM3u(lineup.id, 'not a playlist')).status).toBe(422);
    expect((await importM3u(lineup.id, PLAYLIST, { mode: 'wipe' })).status).toBe(422);

    const exported = await api().get(`${base}/${lineup.id}/export.m3u`).set(auth(token)).buffer(true).parse((res, cb) => {
      let data = '';
      res.on('data', (c: Buffer) => (data += c.toString()));
      res.on('end', () => cb(null, data));
    }).expect(200);
    expect(exported.headers['content-disposition']).toBe('attachment; filename="IPTV-main.m3u"');
    expect(parseM3u(exported.body as string).channels.map((c) => c.name)).toEqual(['Sport One HD', 'World News']);
  });

  it('bulk enables, disables and deletes', async () => {
    const list = await channels(lineup.id);
    const bulk = (action: string, ids: string[]) => api().post(`${base}/${lineup.id}/channels/bulk`).set(auth(token)).send({ action, ids });
    expect((await bulk('disable', [list[0]!.id]).expect(200)).body).toEqual({ affected: 1 });
    expect((await channels(lineup.id))[0]!.enabled).toBe(false);
    expect((await bulk('enable', [list[0]!.id]).expect(200)).body).toEqual({ affected: 1 });
    expect((await bulk('explode', [list[0]!.id])).status).toBe(422);
  });

  it('gives TVs the lineup, its channels and the guide', async () => {
    expect((await tvConfig()).iptv).toBeNull();
    expect((await api().get('/api/v1/device/channels').set(deviceAuth()).expect(200)).body).toEqual({ lineupId: null, version: 0, channels: [] });
    expect((await api().get('/api/v1/device/channels')).status).toBe(401);

    const assigned = (await api().put(`${base}/${lineup.id}/hotels`).set(auth(token)).send({ hotelIds: [hotel.id] }).expect(200)).body as ChannelLineup;
    expect(assigned.hotels).toEqual([{ id: hotel.id, name: hotel.name }]);
    const h = (await api().get(`/api/v1/hotels/${hotel.id}`).set(auth(token)).expect(200)).body as Hotel;
    expect(h).toMatchObject({ lineupId: lineup.id, lineupName: 'IPTV main' });

    const config = await tvConfig();
    expect(config.iptv).toMatchObject({ lineupId: lineup.id, channelCount: 2, guideUpdatedAt: null });
    const list = (await api().get('/api/v1/device/channels').set(deviceAuth()).expect(200)).body as DeviceChannelList;
    expect(list.version).toBe(config.iptv!.version);
    expect(list.channels.map((c) => [c.number, c.name])).toEqual([[5, 'Sport One HD'], [100, 'World News']]);
    expect(list.channels[0]).not.toHaveProperty('epgId');

    // Disabling a channel bumps the version and hides it from TVs.
    await api().post(`${base}/${lineup.id}/channels/bulk`).set(auth(token)).send({ action: 'disable', ids: [list.channels[0]!.id] }).expect(200);
    const config2 = await tvConfig();
    expect(config2.iptv!.version).toBeGreaterThan(config.iptv!.version);
    expect(config2.iptv!.channelCount).toBe(1);
    await api().post(`${base}/${lineup.id}/channels/bulk`).set(auth(token)).send({ action: 'enable', ids: [list.channels[0]!.id] }).expect(200);

    // Guide: gzipped XMLTV; past and unknown channels are left out.
    const now = new Date();
    const epg = (await api().post(`${base}/${lineup.id}/import/epg`).set(auth(token)).attach('guide', gzipSync(guideXml(now)), { filename: 'guide.xml.gz', contentType: 'application/gzip' }).expect(200)).body as EpgImportResult;
    expect(epg).toMatchObject({ programmes: 3, channelsWithGuide: 2, unmatchedEpgIds: ['other.fr'] });
    const status = (await api().get(`${base}/${lineup.id}`).set(auth(token)).expect(200)).body as ChannelLineup;
    expect(status.epg).toMatchObject({ sourceName: 'guide.xml.gz', programmes: 3, channelsWithGuide: 2 });
    expect((await tvConfig()).iptv!.guideUpdatedAt).toBe(status.epg!.importedAt);

    const guide = (await api().get('/api/v1/device/epg?hours=2').set(deviceAuth()).expect(200)).body as Guide;
    const news = list.channels.find((c) => c.name === 'World News')!;
    expect(guide.programmes.filter((p) => p.channelId === news.id).map((p) => p.title)).toEqual(['Morning & News', 'Business']);
    expect(guide.programmes.find((p) => p.title === 'Football')).toBeDefined();
    expect((await api().get('/api/v1/device/epg?hours=500').set(deviceAuth())).status).toBe(422);

    const admin = (await api().get(`${base}/${lineup.id}/guide?hours=1&from=${encodeURIComponent(new Date(now.getTime() + 90 * 60_000).toISOString())}`).set(auth(token)).expect(200)).body as Guide;
    expect(admin.programmes.map((p) => p.title).sort()).toEqual(['Business']);

    const bad = await api().post(`${base}/${lineup.id}/import/epg`).set(auth(token)).attach('guide', Buffer.from('<tv><programme'), { filename: 'g.xml', contentType: 'text/xml' });
    expect(bad.status).toBe(422);
    const none = await api().post(`${base}/${lineup.id}/import/epg`).set(auth(token)).attach('guide', Buffer.from('<tv></tv>'), { filename: 'g.xml', contentType: 'text/xml' });
    expect(none.status).toBe(422);
    // A failed import keeps the guide that was there.
    expect(((await api().get(`${base}/${lineup.id}`).set(auth(token))).body as ChannelLineup).epg!.programmes).toBe(3);
  });

  it('copies lineups and refuses to delete one in use', async () => {
    const copy = (await createLineup({ name: 'IPTV copy', copyFromId: lineup.id }).expect(201)).body as ChannelLineup;
    expect(copy).toMatchObject({ channelCount: 2, hotels: [] });
    expect((await api().delete(`${base}/${lineup.id}`).set(auth(token))).status).toBe(409);
    await api().put(`${base}/${copy.id}/hotels`).set(auth(token)).send({ hotelIds: [hotel.id] }).expect(200);
    expect(((await api().get(`${base}/${lineup.id}`).set(auth(token))).body as ChannelLineup).hotels).toEqual([]);
    await api().delete(`${base}/${lineup.id}`).set(auth(token)).expect(204);
    expect((await api().get(`${base}/${lineup.id}`).set(auth(token))).status).toBe(404);
    const audit = (await api().get('/api/v1/audit-logs?entityType=channel_lineup&pageSize=100').set(auth(token)).expect(200)).body as { data: { action: string }[] };
    expect(audit.data.map((a) => a.action)).toEqual(expect.arrayContaining(['iptv.lineup_create', 'iptv.m3u_import', 'iptv.epg_import', 'iptv.assign', 'iptv.lineup_delete']));
  });
});
