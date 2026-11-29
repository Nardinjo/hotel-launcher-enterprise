import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import request from 'supertest';
import type { Express } from 'express';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ApkUploadResult, DeviceApp, DeviceAppInstall, DeviceConfig, DeviceRegistrationResponse, Hotel, ManagedApp } from '@hle/shared';
import { appStorage } from '../src/services/app-storage.js';
import { installState } from '../src/services/app.service.js';
import { readApk } from '../src/utils/apk.js';
import { fakeApk } from './apk-fixture.js';
import { ADMIN, auth, login, setupApp } from './helpers.js';

let app: Express;
let token: string;
let hotelA: Hotel;
let hotelB: Hotel;
let tvA: DeviceRegistrationResponse;
let tvA2: DeviceRegistrationResponse;
let tvB: DeviceRegistrationResponse;

const api = () => request(app);
const base = '/api/v1/apps';
const upload = (apk: Buffer, notes?: string, as = token) => {
  let req = api().post(`${base}/upload`).set(auth(as));
  if (notes !== undefined) req = req.field('notes', notes);
  return req.attach('apk', apk, { filename: 'app.apk', contentType: 'application/vnd.android.package-archive' });
};
const deviceAuth = (tv: DeviceRegistrationResponse) => ({ Authorization: `Device ${tv.deviceId}:${tv.deviceSecret}` });
const tvConfig = async (tv: DeviceRegistrationResponse) => (await api().get('/api/v1/device/config').set(deviceAuth(tv)).expect(200)).body as DeviceConfig;
const getApp = async (id: string) => (await api().get(`${base}/${id}`).set(auth(token)).expect(200)).body as ManagedApp;
const setHotels = (id: string, hotels: { hotelId: string; releaseId: string | null; showOnHome: boolean }[], as = token) =>
  api().put(`${base}/${id}/hotels`).set(auth(as)).send({ hotels });
const report = (tv: DeviceRegistrationResponse, apps: Record<string, unknown>[]) => api().post('/api/v1/device/apps/report').set(deviceAuth(tv)).send({ apps });

async function enroll(hotel: Hotel, hardwareId: string): Promise<DeviceRegistrationResponse> {
  const code = (await api().post(`/api/v1/hotels/${hotel.id}/enrollment-codes`).set(auth(token)).send({}).expect(201)).body.code as string;
  return (await api().post('/api/v1/devices/register').send({ enrollmentCode: code, hardwareId }).expect(201)).body as DeviceRegistrationResponse;
}

const STREAM_V1 = fakeApk({ packageName: 'com.example.stream', versionCode: 10, versionName: '1.0', label: 'Stream Plus', minSdk: 24, padding: 2048 });
const STREAM_V2 = fakeApk({ packageName: 'com.example.stream', versionCode: 11, versionName: '1.1', label: 'Stream Plus', minSdk: 24 });

beforeAll(async () => {
  app = await setupApp();
  token = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
  hotelA = (await api().post('/api/v1/hotels').set(auth(token)).send({ code: 'APPS-A', name: 'Apps Hotel A', timezone: 'UTC' }).expect(201)).body as Hotel;
  hotelB = (await api().post('/api/v1/hotels').set(auth(token)).send({ code: 'APPS-B', name: 'Apps Hotel B', timezone: 'UTC' }).expect(201)).body as Hotel;
  tvA = await enroll(hotelA, 'apps-tv-a-0001');
  tvA2 = await enroll(hotelA, 'apps-tv-a-0002');
  tvB = await enroll(hotelB, 'apps-tv-b-0001');
});

describe('APK reading', () => {
  it('reads package, version, SDKs and label from the binary manifest', async () => {
    const { mkdtempSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const path = await import('node:path');
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'apk-')), 'a.apk');
    writeFileSync(file, STREAM_V1);
    expect(await readApk(file)).toEqual({ packageName: 'com.example.stream', versionCode: 10, versionName: '1.0', minSdk: 24, targetSdk: 34, label: 'Stream Plus' });
  });

  it('works out each TV state from its report and the rolled out version', () => {
    const row = (version_code: number | null, state: string | null, target_version_code: number | null) => ({ version_code, state, target_version_code });
    expect(installState(row(null, null, null))).toBe('not_installed');
    expect(installState(row(5, 'installed', null))).toBe('installed');
    expect(installState(row(11, 'installed', 11))).toBe('installed');
    expect(installState(row(10, 'installed', 11))).toBe('pending');
    expect(installState(row(null, null, 11))).toBe('pending');
    expect(installState(row(10, 'downloading', 11))).toBe('downloading');
    expect(installState(row(10, 'failed', 11))).toBe('failed');
    expect(installState(row(null, 'needs_device_owner', 11))).toBe('needs_device_owner');
  });
});

describe('App catalog', () => {
  let stream: ManagedApp;
  let v1: string;
  let v2: string;

  it('creates the app from its first APK and adds later versions as releases', async () => {
    const first = (await upload(STREAM_V1, 'First release').expect(201)).body as ApkUploadResult;
    expect(first.createdApp).toBe(true);
    expect(first.app).toMatchObject({ packageName: 'com.example.stream', label: 'Stream Plus', category: 'other', iconUrl: null, hotels: [] });
    expect(first.release).toMatchObject({ versionCode: 10, versionName: '1.0', minSdk: 24, targetSdk: 34, sizeBytes: STREAM_V1.length, notes: 'First release', uploadedBy: ADMIN.email });
    expect(first.release.sha256).toBe(createHash('sha256').update(STREAM_V1).digest('hex'));
    expect(existsSync(appStorage.apkPath(first.app.id, first.release.sha256))).toBe(true);
    v1 = first.release.id;

    const second = (await upload(STREAM_V2).expect(201)).body as ApkUploadResult;
    expect(second.createdApp).toBe(false);
    expect(second.app.id).toBe(first.app.id);
    expect(second.app.releases.map((r) => r.versionCode)).toEqual([11, 10]);
    v2 = second.release.id;
    stream = second.app;

    const dup = await upload(STREAM_V1);
    expect(dup.status).toBe(409);
    expect(dup.body.error.message).toMatch(/1\.0 \(code 10\)/);
  });

  it('rejects files that are not APKs and uploads without a file', async () => {
    const bad = await upload(Buffer.from('not a zip at all'));
    expect(bad.status).toBe(422);
    expect(bad.body.error.details[0].path).toBe('apk');
    const noManifest = await upload(Buffer.from('PK\x05\x06' + '\0'.repeat(18), 'binary'));
    expect(noManifest.status).toBe(422);
    expect((await api().post(`${base}/upload`).set(auth(token)).field('notes', 'x')).status).toBe(422);
  });

  it('adds preinstalled apps by package name and refuses duplicates', async () => {
    const yt = (await api().post(base).set(auth(token)).send({ packageName: 'com.google.android.youtube.tv', label: 'YouTube', category: 'streaming' }).expect(201)).body as ManagedApp;
    expect(yt).toMatchObject({ label: 'YouTube', category: 'streaming', releases: [] });
    expect((await api().post(base).set(auth(token)).send({ packageName: 'com.google.android.youtube.tv', label: 'Again' })).status).toBe(409);
    expect((await api().post(base).set(auth(token)).send({ packageName: 'not a package', label: 'X' })).status).toBe(422);
    const list = (await api().get(base).set(auth(token)).expect(200)).body as ManagedApp[];
    expect(list.map((a) => a.label)).toEqual(expect.arrayContaining(['Stream Plus', 'YouTube']));
  });

  it('edits details and icon', async () => {
    const updated = (await api().patch(`${base}/${stream.id}`).set(auth(token)).send({ label: 'Stream+', description: 'Films and series', category: 'streaming' }).expect(200)).body as ManagedApp;
    expect(updated).toMatchObject({ label: 'Stream+', description: 'Films and series', category: 'streaming' });
    const png = await sharp({ create: { width: 512, height: 300, channels: 4, background: '#e33' } }).png().toBuffer();
    const withIcon = (await api().post(`${base}/${stream.id}/icon`).set(auth(token)).attach('icon', png, { filename: 'i.png', contentType: 'image/png' }).expect(200)).body as ManagedApp;
    expect(withIcon.iconUrl).toMatch(new RegExp(`^/media/apps/${stream.id}/icon-[0-9a-f]+\\.png$`));
    const served = await api().get(withIcon.iconUrl!).expect(200);
    expect(await sharp(served.body as Buffer).metadata()).toMatchObject({ width: 256, height: 256 });
  });

  it('rolls out to hotels, which TVs see in their config and may download', async () => {
    expect((await setHotels(stream.id, [{ hotelId: hotelA.id, releaseId: '00000000-0000-4000-8000-000000000000', showOnHome: true }])).status).toBe(422);
    const rolled = (await setHotels(stream.id, [
      { hotelId: hotelA.id, releaseId: v2, showOnHome: true },
      { hotelId: hotelB.id, releaseId: v1, showOnHome: false },
    ]).expect(200)).body as ManagedApp;
    expect(rolled.hotels.map((h) => [h.hotelName, h.versionCode, h.showOnHome]).sort()).toEqual([['Apps Hotel A', 11, true], ['Apps Hotel B', 10, false]]);

    const config = await tvConfig(tvA);
    expect(config.apps).toHaveLength(1);
    expect(config.apps[0]).toMatchObject({ appId: stream.id, packageName: 'com.example.stream', label: 'Stream+', showOnHome: true, release: { id: v2, versionCode: 11 } });
    const download = await api().get(config.apps[0]!.release!.downloadPath).set(deviceAuth(tvA)).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect(download.headers['content-type']).toBe('application/vnd.android.package-archive');
    expect(download.headers['x-checksum-sha256']).toBe(config.apps[0]!.release!.sha256);
    expect(Buffer.compare(download.body as Buffer, STREAM_V2)).toBe(0);

    // A TV may only download what its own hotel rolls out, and only with device credentials.
    expect((await api().get(`/api/v1/device/apps/releases/${v1}/apk`).set(deviceAuth(tvA))).status).toBe(404);
    expect((await api().get(`/api/v1/device/apps/releases/${v1}/apk`).set(deviceAuth(tvB))).status).toBe(200);
    expect((await api().get(`/api/v1/device/apps/releases/${v2}/apk`)).status).toBe(401);
  });

  it('collects install reports into per-TV states and a summary', async () => {
    await report(tvA, [{ packageName: 'com.example.stream', versionCode: 11, versionName: '1.1', state: 'installed' }]).expect(204);
    // TVs leave out null fields.
    await report(tvA2, [{ packageName: 'com.example.stream', state: 'needs_device_owner', error: 'Set the launcher as device owner' }]).expect(204);
    expect((await report(tvB, [{ packageName: 'com.example.stream', versionCode: 10, state: 'bogus' }])).status).toBe(422);
    await report(tvB, [{ packageName: 'com.example.stream', versionCode: 9, versionName: '0.9', state: 'downloading' }]).expect(204);

    expect((await getApp(stream.id)).installs).toEqual({ devices: 3, upToDate: 1, pending: 1, failed: 1 });
    const rows = (await api().get(`${base}/${stream.id}/installs`).set(auth(token)).expect(200)).body as DeviceAppInstall[];
    const byDevice = Object.fromEntries(rows.map((r) => [r.deviceId, r]));
    expect(byDevice[tvA.deviceId]).toMatchObject({ state: 'installed', versionCode: 11, targetVersionCode: 11, hotelName: 'Apps Hotel A' });
    expect(byDevice[tvA2.deviceId]).toMatchObject({ state: 'needs_device_owner', error: 'Set the launcher as device owner', versionCode: null });
    expect(byDevice[tvB.deviceId]).toMatchObject({ state: 'downloading', versionCode: 9, targetVersionCode: 10 });
    const onlyB = (await api().get(`${base}/${stream.id}/installs?hotelId=${hotelB.id}`).set(auth(token)).expect(200)).body as DeviceAppInstall[];
    expect(onlyB.map((r) => r.deviceId)).toEqual([tvB.deviceId]);

    // Rolling hotel A back to 1.0 makes its up-to-date TV pending again.
    await setHotels(stream.id, [{ hotelId: hotelA.id, releaseId: v1, showOnHome: true }, { hotelId: hotelB.id, releaseId: v1, showOnHome: false }]).expect(200);
    expect((await getApp(stream.id)).installs).toMatchObject({ upToDate: 0, pending: 2, failed: 1 });
    await setHotels(stream.id, [{ hotelId: hotelA.id, releaseId: v2, showOnHome: true }, { hotelId: hotelB.id, releaseId: v1, showOnHome: false }]).expect(200);
  });

  it('orders a hotel home screen', async () => {
    const yt = ((await api().get(base).set(auth(token))).body as ManagedApp[]).find((a) => a.label === 'YouTube')!;
    await setHotels(yt.id, [{ hotelId: hotelA.id, releaseId: null, showOnHome: true }]).expect(200);
    const before = (await api().get(`/api/v1/hotels/${hotelA.id}/apps`).set(auth(token)).expect(200)).body as DeviceApp[];
    expect(before.map((a) => a.label)).toEqual(['Stream+', 'YouTube']);
    expect(before[1]!.release).toBeNull();
    expect((await api().put(`/api/v1/hotels/${hotelA.id}/apps/order`).set(auth(token)).send({ appIds: [yt.id] })).status).toBe(422);
    const after = (await api().put(`/api/v1/hotels/${hotelA.id}/apps/order`).set(auth(token)).send({ appIds: [yt.id, stream.id] }).expect(200)).body as DeviceApp[];
    expect(after.map((a) => a.label)).toEqual(['YouTube', 'Stream+']);
    expect((await tvConfig(tvA)).apps.map((a) => a.label)).toEqual(['YouTube', 'Stream+']);
  });

  it('keeps hotel-scoped staff to apps only their hotels use', async () => {
    const roles = (await api().get('/api/v1/roles').set(auth(token))).body.data as { id: string; key: string }[];
    await api()
      .post('/api/v1/users')
      .set(auth(token))
      .send({ email: 'apps-a@hotel.test', fullName: 'Apps A', password: 'Strong-Password-9', roleIds: [roles.find((r) => r.key === 'hotel_admin')!.id], mustChangePassword: false, allHotels: false, hotelIds: [hotelA.id] })
      .expect(201);
    const scoped = (await login(app, 'apps-a@hotel.test', 'Strong-Password-9')).accessToken;
    const seen = (await api().get(`${base}/${stream.id}`).set(auth(scoped)).expect(200)).body as ManagedApp;
    expect(seen.hotels.map((h) => h.hotelName)).toEqual(['Apps Hotel A']);
    expect(seen.installs.devices).toBe(2);
    expect((await api().patch(`${base}/${stream.id}`).set(auth(scoped)).send({ label: 'Mine' })).status).toBe(403);
    expect((await upload(fakeApk({ packageName: 'com.example.stream', versionCode: 12, label: 'Stream Plus' }), undefined, scoped)).status).toBe(403);
    expect((await setHotels(stream.id, [{ hotelId: hotelB.id, releaseId: v1, showOnHome: true }], scoped)).status).toBe(422);
    expect((await api().get(`/api/v1/hotels/${hotelB.id}/apps`).set(auth(scoped))).status).toBe(404);
    // Taking the app off their own hotel leaves hotel B untouched.
    await setHotels(stream.id, [], scoped).expect(200);
    expect((await getApp(stream.id)).hotels.map((h) => h.hotelName)).toEqual(['Apps Hotel B']);
    await setHotels(stream.id, [{ hotelId: hotelA.id, releaseId: v2, showOnHome: true }, { hotelId: hotelB.id, releaseId: v1, showOnHome: false }]).expect(200);
  });

  it('refuses to delete what hotels use, then deletes releases, files and the app', async () => {
    const inUse = await api().delete(`${base}/${stream.id}/releases/${v1}`).set(auth(token));
    expect(inUse.status).toBe(409);
    expect(inUse.body.error.message).toMatch(/Apps Hotel B/);
    expect((await api().delete(`${base}/${stream.id}`).set(auth(token))).status).toBe(409);

    await setHotels(stream.id, [{ hotelId: hotelA.id, releaseId: v2, showOnHome: true }]).expect(200);
    expect((await tvConfig(tvB)).apps).toEqual([]);
    const sha1 = (await getApp(stream.id)).releases.find((r) => r.id === v1)!.sha256;
    const left = (await api().delete(`${base}/${stream.id}/releases/${v1}`).set(auth(token)).expect(200)).body as ManagedApp;
    expect(left.releases.map((r) => r.id)).toEqual([v2]);
    expect(existsSync(appStorage.apkPath(stream.id, sha1))).toBe(false);

    await setHotels(stream.id, []).expect(200);
    await api().delete(`${base}/${stream.id}`).set(auth(token)).expect(204);
    expect((await api().get(`${base}/${stream.id}`).set(auth(token))).status).toBe(404);
    expect(existsSync(appStorage.apkPath(stream.id, left.releases[0]!.sha256))).toBe(false);
    expect((await tvConfig(tvA)).apps.map((a) => a.label)).toEqual(['YouTube']);

    const audit = (await api().get('/api/v1/audit-logs?entityType=app&pageSize=100').set(auth(token)).expect(200)).body as { data: { action: string }[] };
    expect(audit.data.map((a) => a.action)).toEqual(
      expect.arrayContaining(['app.create', 'app.release_upload', 'app.update', 'app.icon_update', 'app.rollout', 'app.release_delete', 'app.delete']),
    );
  });

  it('needs the apps permissions', async () => {
    const roles = (await api().get('/api/v1/roles').set(auth(token))).body.data as { id: string; key: string }[];
    await api()
      .post('/api/v1/users')
      .set(auth(token))
      .send({ email: 'apps-desk@hotel.test', fullName: 'Desk', password: 'Strong-Password-9', roleIds: [roles.find((r) => r.key === 'front_desk')!.id], mustChangePassword: false, allHotels: true, hotelIds: [] })
      .expect(201);
    const desk = (await login(app, 'apps-desk@hotel.test', 'Strong-Password-9')).accessToken;
    expect((await api().get(base).set(auth(desk))).status).toBe(403);
    expect((await upload(STREAM_V1, undefined, desk)).status).toBe(403);
  });
});
