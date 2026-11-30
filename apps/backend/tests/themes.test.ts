import { existsSync } from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import sharp from 'sharp';
import type { Express } from 'express';
import { beforeAll, describe, expect, it } from 'vitest';
import type { DeviceConfig, DeviceRegistrationResponse, Hotel, Theme, ThemeVersion } from '@hle/shared';
import { DEFAULT_THEME_SETTINGS } from '@hle/shared';
import { ADMIN, auth, login, setupApp } from './helpers.js';

let app: Express;
let token: string;
let hotelA: Hotel;
let hotelB: Hotel;
let tv: DeviceRegistrationResponse;

const jpeg = (w: number, h: number, r = 200) => sharp({ create: { width: w, height: h, channels: 3, background: { r, g: 120, b: 60 } } }).jpeg().toBuffer();
const api = () => request(app);
const createTheme = (body: Record<string, unknown>, t = token) => api().post('/api/v1/themes').set(auth(t)).send(body);
const patch = (id: string, body: Record<string, unknown>, t = token) => api().patch(`/api/v1/themes/${id}`).set(auth(t)).send(body);
const upload = async (id: string, r = 200) => api().post(`/api/v1/themes/${id}/wallpapers`).set(auth(token)).attach('wallpaper', await jpeg(3000, 2000, r), { filename: 'bg.jpg', contentType: 'image/jpeg' });
const tvConfig = async () => (await api().get('/api/v1/device/config').set('Authorization', `Device ${tv.deviceId}:${tv.deviceSecret}`).expect(200)).body as DeviceConfig;
const mediaFile = (url: string) => path.join(process.env.MEDIA_DIR!, url.replace('/media/', ''));

beforeAll(async () => {
  app = await setupApp();
  token = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
  hotelA = (await api().post('/api/v1/hotels').set(auth(token)).send({ code: 'THEME-A', name: 'Theme Hotel A', timezone: 'UTC', accentColor: '#AA3300' }).expect(201)).body as Hotel;
  hotelB = (await api().post('/api/v1/hotels').set(auth(token)).send({ code: 'THEME-B', name: 'Theme Hotel B', timezone: 'UTC' }).expect(201)).body as Hotel;
  const code = (await api().post(`/api/v1/hotels/${hotelA.id}/enrollment-codes`).set(auth(token)).send({}).expect(201)).body.code as string;
  tv = (await api().post('/api/v1/devices/register').send({ enrollmentCode: code, hardwareId: 'theme-tv-0001' }).expect(201)).body as DeviceRegistrationResponse;
});

describe('themes', () => {
  it('gives TVs the built-in look until a theme is assigned', async () => {
    const c = await tvConfig();
    expect(c.branding).toMatchObject({ themeId: null, version: null, accentColor: '#AA3300', wallpaperUrls: [], font: DEFAULT_THEME_SETTINGS.font });
  });

  it('validates names and settings', async () => {
    expect((await createTheme({ name: '' })).status).toBe(422);
    const t = (await createTheme({ name: 'Validation theme' }).expect(201)).body as Theme;
    expect((await createTheme({ name: 'validation THEME' })).status).toBe(409);
    expect((await patch(t.id, { draft: { backgroundColor: 'red' } })).status).toBe(422);
    expect((await patch(t.id, { draft: { overlayPercent: 95 } })).status).toBe(422);
    expect((await patch(t.id, { draft: { slideshowSeconds: 2 } })).status).toBe(422);
    expect((await patch(t.id, { draft: { font: 'comic' } })).status).toBe(422);
    expect((await patch(t.id, { draft: { wallpapers: ['wallpaper-0123456789abcdef.jpg'] } })).status).toBe(422);
    expect((await patch(t.id, { draft: { unknown: 1 } })).status).toBe(422);
    const ok = (await patch(t.id, { draft: { backgroundColor: '#112233', textColor: '#fafafa', slideshowSeconds: 0 } }).expect(200)).body as Theme;
    expect(ok.draft).toMatchObject({ backgroundColor: '#112233', textColor: '#FAFAFA', slideshowSeconds: 0 });
    expect(ok.hasUnpublishedChanges).toBe(true);
  });

  it('drafts, publishes to TVs, keeps versions and rolls back', async () => {
    const t = (await createTheme({ name: 'Seaside', description: 'Blue and calm' }).expect(201)).body as Theme;
    expect(t.published).toBeNull();
    // Assigning needs a published theme.
    expect((await api().put(`/api/v1/themes/${t.id}/hotels`).set(auth(token)).send({ hotelIds: [hotelA.id] })).status).toBe(409);

    const withWallpaper = (await upload(t.id)).body as Theme;
    const file = withWallpaper.draft.wallpapers[0]!;
    expect(file).toMatch(/^wallpaper-[0-9a-f]{16}\.jpg$/);
    const meta = await sharp(mediaFile(`${withWallpaper.mediaPath}${file}`)).metadata();
    // The whole 3:2 picture, fitted inside 1920x1080: nothing cropped.
    expect([meta.width, meta.height, meta.format]).toEqual([1620, 1080, 'jpeg']);
    const portrait = (await api().post(`/api/v1/themes/${t.id}/wallpapers`).set(auth(token)).attach('wallpaper', await jpeg(1200, 1600, 90), { filename: 'tall.jpg', contentType: 'image/jpeg' }).expect(200)).body as Theme;
    const tall = await sharp(mediaFile(`${portrait.mediaPath}${portrait.draft.wallpapers.at(-1)!}`)).metadata();
    expect([tall.width, tall.height]).toEqual([810, 1080]);
    await patch(t.id, { draft: { wallpapers: [file] } }).expect(200);
    const fake = await api().post(`/api/v1/themes/${t.id}/wallpapers`).set(auth(token)).attach('wallpaper', Buffer.from('not an image'), { filename: 'x.jpg', contentType: 'image/jpeg' });
    expect(fake.status).toBe(422);

    await patch(t.id, { draft: { backgroundColor: '#003366', font: 'serif', clockFormat: '12h', showWifi: false } }).expect(200);
    const v1 = (await api().post(`/api/v1/themes/${t.id}/publish`).set(auth(token)).send({ note: 'Launch' }).expect(200)).body as Theme;
    expect(v1).toMatchObject({ publishedVersion: 1, hasUnpublishedChanges: false });
    expect((await api().post(`/api/v1/themes/${t.id}/publish`).set(auth(token)).send({})).status).toBe(409);

    const assigned = (await api().put(`/api/v1/themes/${t.id}/hotels`).set(auth(token)).send({ hotelIds: [hotelA.id] }).expect(200)).body as Theme;
    expect(assigned.hotels).toEqual([{ id: hotelA.id, name: hotelA.name }]);
    expect(((await api().get(`/api/v1/hotels/${hotelA.id}`).set(auth(token))).body as Hotel)).toMatchObject({ themeId: t.id, themeName: 'Seaside' });

    let c = await tvConfig();
    expect(c.branding).toMatchObject({ themeId: t.id, version: 1, backgroundColor: '#003366', font: 'serif', clockFormat: '12h', showWifi: false, accentColor: '#AA3300' });
    expect(c.branding.wallpaperUrls).toEqual([`/media/themes/${t.id}/${file}`]);

    // Editing the draft does not change what TVs show until it is published.
    await patch(t.id, { draft: { accentColor: '#00AA88', wallpapers: [] } }).expect(200);
    expect((await tvConfig()).branding.version).toBe(1);
    expect(existsSync(mediaFile(`/media/themes/${t.id}/${file}`))).toBe(true); // still used by version 1
    await api().post(`/api/v1/themes/${t.id}/publish`).set(auth(token)).send({ note: 'No wallpaper' }).expect(200);
    c = await tvConfig();
    expect(c.branding).toMatchObject({ version: 2, accentColor: '#00AA88', wallpaperUrls: [] });

    // Roll back to version 1: published as version 3, and the draft follows.
    const back = (await api().post(`/api/v1/themes/${t.id}/versions/1/restore`).set(auth(token)).send({}).expect(200)).body as Theme;
    expect(back).toMatchObject({ publishedVersion: 3, hasUnpublishedChanges: false });
    expect(back.draft.wallpapers).toEqual([file]);
    c = await tvConfig();
    expect(c.branding).toMatchObject({ version: 3, accentColor: '#AA3300', wallpaperUrls: [`/media/themes/${t.id}/${file}`] });
    const versions = (await api().get(`/api/v1/themes/${t.id}/versions`).set(auth(token)).expect(200)).body as ThemeVersion[];
    expect(versions.map((v) => [v.version, v.restoredFrom, v.note])).toEqual([[3, 1, 'Restored version 1'], [2, null, 'No wallpaper'], [1, null, 'Launch']]);
    expect(versions[0]!.publishedBy).toBe(ADMIN.email);

    // Discard throws away unpublished edits.
    await patch(t.id, { draft: { textColor: '#000000' } }).expect(200);
    const discarded = (await api().post(`/api/v1/themes/${t.id}/discard`).set(auth(token)).expect(200)).body as Theme;
    expect(discarded.hasUnpublishedChanges).toBe(false);

    // A theme in use cannot be deleted; unassigning returns the hotel to the built-in look.
    expect((await api().delete(`/api/v1/themes/${t.id}`).set(auth(token))).status).toBe(409);
    await api().put(`/api/v1/themes/${t.id}/hotels`).set(auth(token)).send({ hotelIds: [] }).expect(200);
    expect((await tvConfig()).branding.themeId).toBeNull();
    await api().delete(`/api/v1/themes/${t.id}`).set(auth(token)).expect(204);
    expect(existsSync(mediaFile(`/media/themes/${t.id}/${file}`))).toBe(false);

    const audit = await api().get('/api/v1/audit-logs').query({ entityId: t.id, pageSize: 50 }).set(auth(token));
    const actions = (audit.body.data as { action: string }[]).map((a) => a.action);
    for (const a of ['theme.create', 'theme.wallpaper_add', 'theme.publish', 'theme.assign', 'theme.rollback', 'theme.discard', 'theme.delete']) expect(actions).toContain(a);
  });

  it('copies a theme with its wallpapers and limits the number of wallpapers', async () => {
    const src = (await createTheme({ name: 'Copy source' }).expect(201)).body as Theme;
    await upload(src.id, 10);
    const copy = (await createTheme({ name: 'Copy target', copyFromId: src.id }).expect(201)).body as Theme;
    expect(copy.draft.wallpapers).toHaveLength(1);
    expect(existsSync(mediaFile(`${copy.mediaPath}${copy.draft.wallpapers[0]}`))).toBe(true);
    for (let i = 1; i < 10; i++) expect((await upload(src.id, 10 + i * 20)).status).toBe(200);
    expect((await upload(src.id, 250)).status).toBe(409);
  });

  it('keeps hotel-scoped staff to their own hotels', async () => {
    const roles = (await api().get('/api/v1/roles').set(auth(token))).body.data as { id: string; key: string }[];
    await api()
      .post('/api/v1/users')
      .set(auth(token))
      .send({ email: 'brand-a@hotel.test', fullName: 'Brand A', password: 'Strong-Password-9', roleIds: [roles.find((r) => r.key === 'hotel_admin')!.id], mustChangePassword: false, allHotels: false, hotelIds: [hotelA.id] })
      .expect(201);
    const scoped = (await login(app, 'brand-a@hotel.test', 'Strong-Password-9')).accessToken;
    const shared = (await createTheme({ name: 'Chain standard' }).expect(201)).body as Theme;
    await api().post(`/api/v1/themes/${shared.id}/publish`).set(auth(token)).send({}).expect(200);
    await api().put(`/api/v1/themes/${shared.id}/hotels`).set(auth(token)).send({ hotelIds: [hotelA.id, hotelB.id] }).expect(200);

    // They see only their hotel on the theme and cannot change a theme another hotel uses.
    const seen = (await api().get(`/api/v1/themes/${shared.id}`).set(auth(scoped)).expect(200)).body as Theme;
    expect(seen.hotels.map((h) => h.id)).toEqual([hotelA.id]);
    expect((await patch(shared.id, { description: 'x' }, scoped)).status).toBe(403);
    expect((await api().put(`/api/v1/themes/${shared.id}/hotels`).set(auth(scoped)).send({ hotelIds: [hotelB.id] })).status).toBe(422);

    // Their own theme: they can publish it and move their hotel to it, leaving hotel B alone.
    const own = (await createTheme({ name: 'Hotel A look' }, scoped).expect(201)).body as Theme;
    await api().post(`/api/v1/themes/${own.id}/publish`).set(auth(scoped)).send({}).expect(200);
    await api().put(`/api/v1/themes/${own.id}/hotels`).set(auth(scoped)).send({ hotelIds: [hotelA.id] }).expect(200);
    const after = (await api().get(`/api/v1/themes/${shared.id}`).set(auth(token))).body as Theme;
    expect(after.hotels.map((h) => h.id)).toEqual([hotelB.id]);
    expect((await tvConfig()).branding.themeId).toBe(own.id);
  });
});
