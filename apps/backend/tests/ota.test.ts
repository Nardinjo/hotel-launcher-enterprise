import request from 'supertest';
import type { Express } from 'express';
import { beforeAll, describe, expect, it } from 'vitest';
import type { DeviceConfig, DeviceRegistrationResponse, Hotel, LauncherBuild, OtaCampaign, OtaDeviceProgress } from '@hle/shared';
import { coverage, deviceState, rolloutBucket } from '../src/services/ota.service.js';
import { deviceService } from '../src/services/device.service.js';
import { fakeApk } from './apk-fixture.js';
import { ADMIN, auth, login, setupApp } from './helpers.js';

let app: Express;
let token: string;
let hotelA: Hotel;
let hotelB: Hotel;
const tvs: DeviceRegistrationResponse[] = [];
let tvB: DeviceRegistrationResponse;

const api = () => request(app);
const launcher = (versionCode: number) => fakeApk({ packageName: 'com.hle.launcher', versionCode, versionName: `1.${versionCode}`, label: 'Hotel Launcher' });
const upload = (apk: Buffer, as = token) => api().post('/api/v1/ota/builds/upload').set(auth(as)).field('notes', 'Fixes').attach('apk', apk, { filename: 'launcher.apk', contentType: 'application/vnd.android.package-archive' });
const deviceAuth = (tv: DeviceRegistrationResponse) => ({ Authorization: `Device ${tv.deviceId}:${tv.deviceSecret}` });
const otaOf = async (tv: DeviceRegistrationResponse) => ((await api().get('/api/v1/device/config').set(deviceAuth(tv)).expect(200)).body as DeviceConfig).ota;
const campaign = async (id: string) => (await api().get(`/api/v1/ota/campaigns/${id}`).set(auth(token)).expect(200)).body as OtaCampaign;
const act = (id: string, action: string) => api().post(`/api/v1/ota/campaigns/${id}/actions`).set(auth(token)).send({ action });
const report = (tv: DeviceRegistrationResponse, body: Record<string, unknown>) => api().post('/api/v1/device/ota/report').set(deviceAuth(tv)).send(body);

async function enroll(hotel: Hotel, hardwareId: string, launcherVersionCode: number) {
  const code = (await api().post(`/api/v1/hotels/${hotel.id}/enrollment-codes`).set(auth(token)).send({}).expect(201)).body.code as string;
  return (await api().post('/api/v1/devices/register').send({ enrollmentCode: code, hardwareId, launcherVersion: '1.1', launcherVersionCode }).expect(201)).body as DeviceRegistrationResponse;
}

beforeAll(async () => {
  app = await setupApp();
  token = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
  hotelA = (await api().post('/api/v1/hotels').set(auth(token)).send({ code: 'OTA-A', name: 'OTA Hotel A', timezone: 'UTC' }).expect(201)).body as Hotel;
  hotelB = (await api().post('/api/v1/hotels').set(auth(token)).send({ code: 'OTA-B', name: 'OTA Hotel B', timezone: 'UTC' }).expect(201)).body as Hotel;
  for (let i = 0; i < 12; i++) tvs.push(await enroll(hotelA, `ota-tv-a-${String(i).padStart(4, '0')}`, 1));
  tvB = await enroll(hotelB, 'ota-tv-b-0001', 1);
});

describe('OTA targeting', () => {
  it('places each TV in a fixed bucket and widens only by adding TVs', () => {
    const ids = Array.from({ length: 400 }, (_, i) => `device-${i}`);
    const buckets = ids.map((d) => rolloutBucket('c1', d));
    expect(buckets.every((b) => b >= 0 && b < 100)).toBe(true);
    expect(rolloutBucket('c1', 'device-1')).toBe(buckets[1]);
    const reached = (percent: number) => new Set(ids.filter((d) => coverage({ id: 'c1', tags: [], rolloutPercent: percent, buildVersionCode: 2 }, { id: d, tags: [] }) === 'reached'));
    const ten = reached(10);
    const fifty = reached(50);
    expect([...ten].every((d) => fifty.has(d))).toBe(true);
    expect(fifty.size).toBeGreaterThan(140);
    expect(fifty.size).toBeLessThan(260);
    expect(reached(100).size).toBe(400);
    expect(coverage({ id: 'c1', tags: ['lobby'], rolloutPercent: 100, buildVersionCode: 2 }, { id: 'x', tags: ['suite'] })).toBe('excluded');
  });

  it('trusts the launcher version over reports', () => {
    expect(deviceState({ launcher_version_code: 3, state: 'failed' }, 3)).toBe('updated');
    expect(deviceState({ launcher_version_code: 2, state: 'downloading' }, 3)).toBe('downloading');
    expect(deviceState({ launcher_version_code: null, state: null }, 3)).toBe('waiting');
  });
});

describe('Launcher builds and campaigns', () => {
  let build2: LauncherBuild;
  let c: OtaCampaign;

  it('accepts launcher builds only, once per version', async () => {
    build2 = (await upload(launcher(2)).expect(201)).body as LauncherBuild;
    expect(build2).toMatchObject({ versionCode: 2, versionName: '1.2', notes: 'Fixes', campaignCount: 0, deviceCount: 0 });
    expect((await upload(launcher(2))).status).toBe(409);
    const other = await upload(fakeApk({ packageName: 'com.example.other', versionCode: 5 }));
    expect(other.status).toBe(422);
    expect(other.body.error.details[0].message).toMatch(/not the launcher/);
    const builds = (await api().get('/api/v1/ota/builds').set(auth(token)).expect(200)).body as LauncherBuild[];
    expect(builds.map((b) => b.versionCode)).toEqual([2]);
    const old = (await upload(launcher(1)).expect(201)).body as LauncherBuild;
    expect(old.deviceCount).toBe(13);
  });

  it('creates a draft that reaches no TV until started', async () => {
    const bad = await api().post('/api/v1/ota/campaigns').set(auth(token)).send({ name: 'x', buildId: build2.id, hotelIds: [], rolloutPercent: 10, windowStart: '02:00', windowEnd: '05:00' });
    expect(bad.status).toBe(422);
    c = (await api()
      .post('/api/v1/ota/campaigns')
      .set(auth(token))
      .send({ name: 'Launcher 1.2', buildId: build2.id, hotelIds: [hotelA.id], rolloutPercent: 25, windowStart: '02:00', windowEnd: '05:00', pauseAfterFailures: 2 })
      .expect(201)).body as OtaCampaign;
    expect(c).toMatchObject({ status: 'draft', buildVersionCode: 2, hotels: [{ id: hotelA.id, name: 'OTA Hotel A' }], tags: [], rolloutPercent: 25 });
    expect(c.progress.targeted + c.progress.notYetReached).toBe(12);
    expect(await otaOf(tvs[0]!)).toBeNull();
    expect((await act(c.id, 'pause')).status).toBe(409);
  });

  it('offers the build to the TVs it reaches, which may download it', async () => {
    c = (await act(c.id, 'start').expect(200)).body as OtaCampaign;
    expect(c.status).toBe('running');
    expect(c.startedAt).not.toBeNull();
    const offered = [];
    for (const tv of tvs) if (await otaOf(tv)) offered.push(tv);
    expect(offered.length).toBe(c.progress.targeted);
    // Widen to everyone; changing the build of a running campaign is refused.
    const body = { name: 'Launcher 1.2', buildId: build2.id, hotelIds: [hotelA.id], tags: [], rolloutPercent: 100, windowStart: '00:00', windowEnd: '00:00', pauseAfterFailures: 2 };
    c = (await api().put(`/api/v1/ota/campaigns/${c.id}`).set(auth(token)).send(body).expect(200)).body as OtaCampaign;
    expect(c.progress).toMatchObject({ targeted: 12, notYetReached: 0, waiting: 12 });
    expect((await api().put(`/api/v1/ota/campaigns/${c.id}`).set(auth(token)).send({ ...body, rolloutPercent: 50 })).status).toBe(409);
    expect((await api().put(`/api/v1/ota/campaigns/${c.id}`).set(auth(token)).send({ ...body, hotelIds: [hotelA.id, hotelB.id] })).status).toBe(409);

    const ota = (await otaOf(tvs[0]!))!;
    expect(ota).toMatchObject({ campaignId: c.id, windowStart: '00:00', windowEnd: '00:00', build: { id: build2.id, versionCode: 2, sha256: build2.sha256, sizeBytes: build2.sizeBytes } });
    const apk = await api().get(ota.build.downloadPath).set(deviceAuth(tvs[0]!)).expect(200);
    expect(apk.headers['x-checksum-sha256']).toBe(build2.sha256);
    expect(await otaOf(tvB)).toBeNull();
    expect((await api().get(ota.build.downloadPath).set(deviceAuth(tvB))).status).toBe(404);
    expect((await report(tvB, { campaignId: c.id, state: 'downloading' })).status).toBe(404);
  });

  it('tracks progress, pauses after too many failures and completes when all are updated', async () => {
    await report(tvs[0]!, { campaignId: c.id, state: 'downloading' }).expect(204);
    await report(tvs[1]!, { campaignId: c.id, state: 'needs_device_owner', error: 'Not device owner' }).expect(204);
    expect((await campaign(c.id)).progress).toMatchObject({ inProgress: 1, failed: 1, waiting: 10 });
    await report(tvs[2]!, { campaignId: c.id, state: 'failed', error: 'INSTALL_FAILED_INSUFFICIENT_STORAGE' }).expect(204);
    expect((await campaign(c.id)).status).toBe('paused');
    expect(await otaOf(tvs[3]!)).toBeNull();
    const failed = (await api().get(`/api/v1/ota/campaigns/${c.id}/devices?state=failed`).set(auth(token)).expect(200)).body as OtaDeviceProgress[];
    expect(failed).toEqual([expect.objectContaining({ deviceId: tvs[2]!.deviceId, error: 'INSTALL_FAILED_INSUFFICIENT_STORAGE', launcherVersionCode: 1 })]);

    await api().put(`/api/v1/ota/campaigns/${c.id}`).set(auth(token)).send({ name: 'Launcher 1.2', buildId: build2.id, hotelIds: [hotelA.id], tags: [], rolloutPercent: 100, windowStart: '00:00', windowEnd: '00:00', pauseAfterFailures: 0 }).expect(200);
    await act(c.id, 'resume').expect(200);
    // TVs restart on the new launcher; its heartbeat-reported version (here: re-enrolment facts) makes them updated.
    for (const tv of tvs.slice(0, 11)) await report(tv, { campaignId: c.id, state: 'updated' }).expect(204);
    expect((await campaign(c.id)).status).toBe('running');
    await report(tvs[11]!, { campaignId: c.id, state: 'updated' }).expect(204);
    const done = await campaign(c.id);
    expect(done.status).toBe('completed');
    expect(done.completedAt).not.toBeNull();
    expect(done.progress).toMatchObject({ targeted: 12, updated: 12, failed: 0 });
    expect((await act(c.id, 'resume')).status).toBe(409);
  });

  it('targets by tag and keeps hotel-scoped staff to their hotels', async () => {
    await api().put(`/api/v1/devices/${tvB.deviceId}/tags`).set(auth(token)).send({ tags: ['lobby'] }).expect(200);
    const build3 = (await upload(launcher(3)).expect(201)).body as LauncherBuild;
    const tagged = (await api()
      .post('/api/v1/ota/campaigns')
      .set(auth(token))
      .send({ name: 'Lobby first', buildId: build3.id, hotelIds: [hotelA.id, hotelB.id], tags: ['lobby'], rolloutPercent: 100, windowStart: '01:00', windowEnd: '23:00' })
      .expect(201)).body as OtaCampaign;
    expect(tagged.progress.targeted).toBe(1);
    await act(tagged.id, 'start').expect(200);
    expect((await otaOf(tvB))?.build.versionCode).toBe(3);
    expect(await otaOf(tvs[0]!)).toBeNull();

    const roles = (await api().get('/api/v1/roles').set(auth(token))).body.data as { id: string; key: string }[];
    await api()
      .post('/api/v1/users')
      .set(auth(token))
      .send({ email: 'ota-a@hotel.test', fullName: 'OTA A', password: 'Strong-Password-9', roleIds: [roles.find((r) => r.key === 'hotel_admin')!.id], mustChangePassword: false, allHotels: false, hotelIds: [hotelA.id] })
      .expect(201);
    const scoped = (await login(app, 'ota-a@hotel.test', 'Strong-Password-9')).accessToken;
    const seen = (await api().get(`/api/v1/ota/campaigns/${tagged.id}`).set(auth(scoped)).expect(200)).body as OtaCampaign;
    expect(seen.hotels.map((h) => h.name)).toEqual(['OTA Hotel A']);
    expect((await api().post(`/api/v1/ota/campaigns/${tagged.id}/actions`).set(auth(scoped)).send({ action: 'pause' })).status).toBe(403);
    const own = await api().post('/api/v1/ota/campaigns').set(auth(scoped)).send({ name: 'B too', buildId: build3.id, hotelIds: [hotelB.id], rolloutPercent: 10, windowStart: '02:00', windowEnd: '04:00' });
    expect(own.status).toBe(422);

    // A build in use cannot be deleted; a cancelled campaign can be, then its build.
    expect((await api().delete(`/api/v1/ota/builds/${build3.id}`).set(auth(token))).status).toBe(409);
    expect((await api().delete(`/api/v1/ota/campaigns/${tagged.id}`).set(auth(token))).status).toBe(409);
    await act(tagged.id, 'cancel').expect(200);
    expect(await otaOf(tvB)).toBeNull();
    await api().delete(`/api/v1/ota/campaigns/${tagged.id}`).set(auth(token)).expect(204);
    await api().delete(`/api/v1/ota/builds/${build3.id}`).set(auth(token)).expect(204);

    const audit = (await api().get('/api/v1/audit-logs?pageSize=200').set(auth(token)).expect(200)).body as { data: { action: string }[] };
    expect(audit.data.map((a) => a.action)).toEqual(
      expect.arrayContaining(['ota.build_upload', 'ota.build_delete', 'ota.campaign_create', 'ota.campaign_update', 'ota.campaign_start', 'ota.campaign_pause', 'ota.campaign_resume', 'ota.campaign_complete', 'ota.campaign_cancel', 'ota.campaign_delete']),
    );
  });

  it('stores the launcher version code and completes a campaign when the last TV restarts updated', async () => {
    const device = (await api().get(`/api/v1/devices/${tvs[0]!.deviceId}`).set(auth(token)).expect(200)).body as { launcherVersionCode: number | null };
    expect(device.launcherVersionCode).toBe(1);

    const build4 = (await upload(launcher(4)).expect(201)).body as LauncherBuild;
    const c4 = (await api()
      .post('/api/v1/ota/campaigns')
      .set(auth(token))
      .send({ name: 'Hotel B', buildId: build4.id, hotelIds: [hotelB.id], rolloutPercent: 100, windowStart: '00:00', windowEnd: '00:00' })
      .expect(201)).body as OtaCampaign;
    await act(c4.id, 'start').expect(200);
    // The new launcher's first heartbeat carries its version before it gets to report.
    await deviceService.heartbeat(tvB.deviceId, { launcherVersionCode: 4, metrics: {} }, null);
    const after = (await api().get(`/api/v1/devices/${tvB.deviceId}`).set(auth(token)).expect(200)).body as { launcherVersionCode: number | null };
    expect(after.launcherVersionCode).toBe(4);
    const done = await campaign(c4.id);
    expect(done.status).toBe('completed');
    expect(done.progress).toMatchObject({ targeted: 1, updated: 1 });
  });
});

describe('Installing a build on one TV', () => {
  it('offers the picked build to that TV only, at any time, and the latest pick wins', async () => {
    const hotelC = (await api().post('/api/v1/hotels').set(auth(token)).send({ code: 'OTA-C', name: 'OTA Hotel C', timezone: 'UTC' }).expect(201)).body as Hotel;
    const tvC1 = await enroll(hotelC, 'ota-tv-c-0001', 1);
    const tvC2 = await enroll(hotelC, 'ota-tv-c-0002', 1);
    await deviceService.heartbeat(tvC1.deviceId, { launcherVersionCode: 1, metrics: {} }, null);
    const builds = (await api().get('/api/v1/ota/builds').set(auth(token)).expect(200)).body as LauncherBuild[];
    const build2 = builds.find((b) => b.versionCode === 2)!;
    const build5 = (await upload(launcher(5)).expect(201)).body as LauncherBuild;
    const install = (tv: DeviceRegistrationResponse | string, buildId: string, as = token) =>
      api().post(`/api/v1/ota/devices/${typeof tv === 'string' ? tv : tv.deviceId}/install`).set(auth(as)).send({ buildId });

    const first = (await install(tvC1, build5.id).expect(201)).body as OtaCampaign;
    expect(first).toMatchObject({ status: 'running', buildVersionCode: 5, rolloutPercent: 100, windowStart: '00:00', windowEnd: '00:00', hotels: [{ id: hotelC.id }] });
    expect(first.device?.id).toBe(tvC1.deviceId);
    expect(first.progress).toMatchObject({ targeted: 1, waiting: 1, notYetReached: 0 });
    expect(await otaOf(tvC1)).toMatchObject({ campaignId: first.id, windowStart: '00:00', windowEnd: '00:00', immediate: true, build: { versionCode: 5 } });
    // The TV says why it has not started; the dashboard shows it.
    await report(tvC1, { campaignId: first.id, state: 'waiting', error: 'Waiting: the TV is in use' }).expect(204);
    const waiting = (await api().get(`/api/v1/ota/campaigns/${first.id}/devices`).set(auth(token)).expect(200)).body as OtaDeviceProgress[];
    expect(waiting).toEqual([expect.objectContaining({ deviceId: tvC1.deviceId, state: 'waiting', error: 'Waiting: the TV is in use' })]);
    const status = (await api().get(`/api/v1/devices/${tvC1.deviceId}`).set(auth(token)).expect(200)).body.status as string;
    const sent = (await api().get(`/api/v1/devices/${tvC1.deviceId}/commands`).set(auth(token)).expect(200)).body.data as { type: string }[];
    // Online: the home screen is brought up so launchers that wait for it start now.
    expect(status).not.toBe('offline');
    expect(sent.map((x) => x.type)).toContain('go_home');
    expect(await otaOf(tvC2)).toBeNull();
    const ota = (await otaOf(tvC1))!;
    expect((await api().get(ota.build.downloadPath).set(deviceAuth(tvC2))).status).toBe(404);
    await api().get(ota.build.downloadPath).set(deviceAuth(tvC1)).expect(200);

    // Picking again replaces the earlier pick.
    const second = (await install(tvC1, build2.id).expect(201)).body as OtaCampaign;
    expect((await campaign(first.id)).status).toBe('cancelled');
    expect((await otaOf(tvC1))?.build.versionCode).toBe(2);

    // Not older than what the TV runs, not outside the user's hotels, not an unknown TV or build.
    expect((await install(tvB, build2.id)).status).toBe(409);
    expect((await install(tvC1, '00000000-0000-4000-8000-000000000000')).status).toBe(422);
    expect((await install('00000000-0000-4000-8000-000000000000', build5.id)).status).toBe(404);
    const scoped = (await login(app, 'ota-a@hotel.test', 'Strong-Password-9')).accessToken;
    expect((await install(tvC1, build5.id, scoped)).status).toBe(404);

    // The TV restarts on the new launcher: the pick is done.
    await deviceService.heartbeat(tvC1.deviceId, { launcherVersionCode: 2, metrics: {} }, null);
    const done = await campaign(second.id);
    expect(done.status).toBe('completed');
    expect(done.progress).toMatchObject({ targeted: 1, updated: 1 });
    expect(await otaOf(tvC1)).toBeNull();

    const audit = (await api().get('/api/v1/audit-logs').query({ action: 'ota.install_on_device' }).set(auth(token)).expect(200)).body as { data: unknown[] };
    expect(audit.data).toHaveLength(2);
  });
});

describe('launcher shipped with a release', () => {
  it('lists the APK in the release image under Launcher updates once, and ignores other files', async () => {
    const { mkdtemp, writeFile, readdir } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const path = await import('node:path');
    const { otaService } = await import('../src/services/ota.service.js');
    const dir = await mkdtemp(path.join(tmpdir(), 'hle-bundled-'));
    await writeFile(path.join(dir, 'hotel-launcher-9.0.0.apk'), launcher(900));
    await writeFile(path.join(dir, 'README.md'), 'not an app');
    await writeFile(path.join(dir, 'broken.apk'), 'not an apk either');

    await otaService.importBundledBuilds(dir);
    await otaService.importBundledBuilds(dir);

    const builds = (await api().get('/api/v1/ota/builds').set(auth(token)).expect(200)).body as LauncherBuild[];
    const shipped = builds.filter((b) => b.versionCode === 900);
    expect(shipped).toHaveLength(1);
    expect(shipped[0]!.notes).toMatch(/^Included in release /);
    expect(shipped[0]!.uploadedBy).toBeNull();
    // The image's copy stays where it is.
    expect((await readdir(dir)).sort()).toEqual(['README.md', 'broken.apk', 'hotel-launcher-9.0.0.apk']);

    const audit = (await api().get('/api/v1/audit-logs').query({ action: 'ota.build_upload' }).set(auth(token)).expect(200)).body as { data: { metadata: { versionCode?: number } }[] };
    expect(audit.data.filter((e) => e.metadata.versionCode === 900)).toHaveLength(1);
  });
});
