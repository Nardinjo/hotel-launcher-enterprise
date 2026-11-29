import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  messageStatus,
  renderMessage,
  type DeviceConfig,
  type DeviceRegistrationResponse,
  type GuestMessage,
  type Hotel,
  type MessageInput,
  type MessageRecipient,
  type MessageTemplate,
  type Paginated,
  type Room,
} from '@hle/shared';
import { db } from '../src/database/knex.js';
import { eventBus } from '../src/realtime/event-bus.js';
import { messageService } from '../src/services/message.service.js';
import { ADMIN, auth, login, setupApp } from './helpers.js';

let app: Express;
let token: string;
let hotel: Hotel;
let hotelB: Hotel;
const rooms: Record<string, Room> = {};
const tvs: Record<string, DeviceRegistrationResponse> = {};
const api = () => request(app);
const deviceAuth = (tv: DeviceRegistrationResponse) => ({ Authorization: `Device ${tv.deviceId}:${tv.deviceSecret}` });
const tvMessages = async (name: string) => ((await api().get('/api/v1/device/config').set(deviceAuth(tvs[name]!)).expect(200)).body as DeviceConfig).messages;
const changed: { hotelId?: string; deviceId?: string }[] = [];
const off = eventBus.on('device.config_changed', (e) => changed.push(e));

const input = (over: Partial<MessageInput> = {}): MessageInput => ({
  kind: 'message',
  title: 'Welcome {guest}',
  body: 'Breakfast is served until 10:30 in room {room}\'s restaurant.',
  translations: {},
  hotelId: hotel.id,
  audience: 'all',
  roomIds: [],
  floors: [],
  sendAt: null,
  expiresInMinutes: 60,
  ...over,
});
const send = (over: Partial<MessageInput> = {}, as = token) => api().post('/api/v1/messages').set(auth(as)).send(input(over));

async function enroll(h: Hotel, hardwareId: string, roomId: string | null, name: string) {
  const code = (await api().post(`/api/v1/hotels/${h.id}/enrollment-codes`).set(auth(token)).send({}).expect(201)).body.code as string;
  const tv = (await api().post('/api/v1/devices/register').send({ enrollmentCode: code, hardwareId }).expect(201)).body as DeviceRegistrationResponse;
  await api().patch(`/api/v1/devices/${tv.deviceId}`).set(auth(token)).send({ name, roomId }).expect(200);
  return tv;
}

beforeAll(async () => {
  app = await setupApp();
  token = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
  hotel = (await api().post('/api/v1/hotels').set(auth(token))
    .send({ code: 'MSG-A', name: 'Message Hotel', timezone: 'Europe/Rome', defaultLanguage: 'en', guestLanguages: ['en', 'it'] }).expect(201)).body as Hotel;
  hotelB = (await api().post('/api/v1/hotels').set(auth(token)).send({ code: 'MSG-B', name: 'Other Hotel', timezone: 'UTC' }).expect(201)).body as Hotel;
  for (const [number, floor] of [['101', '1'], ['102', '1'], ['201', '2']] as const) {
    rooms[number] = (await api().post(`/api/v1/hotels/${hotel.id}/rooms`).set(auth(token)).send({ number, floor }).expect(201)).body as Room;
  }
  tvs['101'] = await enroll(hotel, 'msg-tv-101-0001', rooms['101']!.id, 'TV 101');
  tvs['102'] = await enroll(hotel, 'msg-tv-102-0001', rooms['102']!.id, 'TV 102');
  tvs.lobby = await enroll(hotel, 'msg-tv-lobby-01', null, 'Lobby TV');
  await api().post(`/api/v1/hotels/${hotel.id}/rooms/${rooms['101']!.id}/check-in`).set(auth(token)).send({ guestName: 'Giulia Rossi', language: 'it' }).expect(200);
});

afterAll(() => off());

describe('message text', () => {
  const m = { kind: 'message' as const, title: 'Hello {guest}', body: 'Room {room}', translations: { it: { title: 'Ciao {guest}', body: 'Camera {room}' } } };

  it('picks the guest language, then the hotel default, then the base text', () => {
    expect(renderMessage(m, ['it', 'en'], { guest: 'Ana', room: '12' })).toEqual({ title: 'Ciao Ana', body: 'Camera 12' });
    expect(renderMessage(m, ['de', 'it'], { guest: null, room: null })).toEqual({ title: 'Ciao Guest', body: 'Camera' });
    expect(renderMessage(m, ['it-CH'], { guest: 'Ana', room: '1' }).title).toBe('Ciao Ana');
    expect(renderMessage(m, [null, 'fr'], { guest: 'Ana', room: '1' })).toEqual({ title: 'Hello Ana', body: 'Room 1' });
  });

  it('derives expiry', () => {
    const at = new Date('2026-11-29T10:00:00Z');
    expect(messageStatus({ status: 'sent', expiresAt: '2026-11-29T09:59:59Z' }, at)).toBe('expired');
    expect(messageStatus({ status: 'sent', expiresAt: '2026-11-29T10:00:01Z' }, at)).toBe('sent');
    expect(messageStatus({ status: 'withdrawn', expiresAt: '2026-11-29T09:00:00Z' }, at)).toBe('withdrawn');
  });
});

describe('sending messages', () => {
  it('validates the form', async () => {
    const bad: Partial<MessageInput>[] = [
      { title: '' },
      { body: 'x'.repeat(1001) },
      { audience: 'rooms', roomIds: [] },
      { audience: 'floors', floors: [] },
      { audience: 'rooms', roomIds: [rooms['101']!.id, '00000000-0000-4000-8000-000000000000'] },
      { expiresInMinutes: 5 },
      { translations: { Italian: { title: 'x', body: 'y' } } },
      { sendAt: new Date(Date.now() - 10 * 60_000).toISOString() },
      { sendAt: new Date(Date.now() + 100 * 86_400_000).toISOString() },
      { audience: 'rooms', roomIds: [rooms['201']!.id] },
    ];
    for (const over of bad) expect((await send(over)).status, JSON.stringify(over)).toBe(422);
    const noTv = await send({ audience: 'rooms', roomIds: [rooms['201']!.id] });
    expect(noTv.body.error.details[0].message).toBe('None of these rooms has a TV');
    expect((await api().get('/api/v1/messages').set(auth(token)).expect(200)).body.meta.total).toBe(0);
  });

  it('reaches the guest in their language and leaves when they check out', async () => {
    changed.length = 0;
    const res = await send({
      audience: 'rooms',
      roomIds: [rooms['101']!.id, rooms['201']!.id],
      translations: { it: { title: 'Benvenuta {guest}', body: 'La colazione è servita fino alle 10:30.' } },
    }).expect(201);
    const msg = res.body as GuestMessage;
    expect(msg).toMatchObject({ status: 'sent', audienceLabel: 'Rooms 101, 201', counts: { tvs: 1, delivered: 0, read: 0, roomsWithoutTv: 1 } });
    expect(changed).toEqual([{ deviceId: tvs['101']!.deviceId }]);

    const shown = await tvMessages('101');
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ id: msg.id, kind: 'message', title: 'Benvenuta Giulia Rossi', read: false });
    expect(await tvMessages('102')).toEqual([]);
    expect(await tvMessages('lobby')).toEqual([]);
    expect(((await api().get(`/api/v1/messages/${msg.id}`).set(auth(token)).expect(200)).body as GuestMessage).counts.delivered).toBe(1);

    await api().post(`/api/v1/device/messages/${msg.id}/read`).set(deviceAuth(tvs['101']!)).expect(204);
    expect((await api().post(`/api/v1/device/messages/${msg.id}/read`).set(deviceAuth(tvs['102']!))).status).toBe(404);
    expect((await tvMessages('101'))[0]!.read).toBe(true);
    const recipients = (await api().get(`/api/v1/messages/${msg.id}/recipients`).set(auth(token)).expect(200)).body as MessageRecipient[];
    expect(recipients).toHaveLength(1);
    expect(recipients[0]).toMatchObject({ deviceName: 'TV 101', roomNumber: '101', guestName: 'Giulia Rossi', checkedOut: false });
    expect(recipients[0]!.readAt).not.toBeNull();

    await api().post(`/api/v1/hotels/${hotel.id}/rooms/${rooms['101']!.id}/check-out`).set(auth(token)).send({}).expect(200);
    expect(await tvMessages('101')).toEqual([]);
    expect(((await api().get(`/api/v1/messages/${msg.id}/recipients`).set(auth(token))).body as MessageRecipient[])[0]!.checkedOut).toBe(true);
    await api().post(`/api/v1/hotels/${hotel.id}/rooms/${rooms['101']!.id}/check-in`).set(auth(token)).send({ guestName: 'Tom Baker' }).expect(200);
    expect(await tvMessages('101')).toEqual([]);
  });

  it('targets all TVs, occupied rooms and floors', async () => {
    changed.length = 0;
    const all = (await send({ title: 'Pool closed', body: 'The pool is closed today, {guest}.' }).expect(201)).body as GuestMessage;
    expect(all.counts.tvs).toBe(3);
    expect(changed).toEqual([{ hotelId: hotel.id }]);
    // Hotel-wide messages follow whoever is staying now.
    expect((await tvMessages('101')).find((m) => m.id === all.id)?.body).toBe('The pool is closed today, Tom Baker.');
    expect((await tvMessages('lobby')).find((m) => m.id === all.id)?.body).toBe('The pool is closed today, Guest.');

    const occupied = (await send({ audience: 'occupied' }).expect(201)).body as GuestMessage;
    expect(occupied).toMatchObject({ audienceLabel: 'Occupied rooms', counts: { tvs: 1 } });
    const floors = (await send({ audience: 'floors', floors: ['1', '2'] }).expect(201)).body as GuestMessage;
    expect(floors).toMatchObject({ audienceLabel: 'Floors 1, 2', counts: { tvs: 2, roomsWithoutTv: 1 } });
    expect((await tvMessages('102')).map((m) => m.id)).toEqual(expect.arrayContaining([all.id, floors.id]));
  });

  it('sends scheduled messages when their time comes', async () => {
    const later = new Date(Date.now() + 3_600_000).toISOString();
    const msg = (await send({ title: 'Spa opening', sendAt: later }).expect(201)).body as GuestMessage;
    expect(msg).toMatchObject({ status: 'scheduled', sendAt: later, sentAt: null, counts: { tvs: 0 } });
    expect(Date.parse(msg.expiresAt)).toBe(Date.parse(later) + 3_600_000);
    expect((await tvMessages('lobby')).some((m) => m.id === msg.id)).toBe(false);
    expect((await api().get('/api/v1/messages?status=scheduled').set(auth(token))).body.data.map((m: GuestMessage) => m.id)).toEqual([msg.id]);

    expect(await messageService.sendDue()).toBe(0);
    await db('guest_messages').where({ id: msg.id }).update({ send_at: new Date(Date.now() - 1000).toISOString() });
    changed.length = 0;
    expect(await messageService.sendDue()).toBe(1);
    expect(await messageService.sendDue()).toBe(0);
    expect(changed).toEqual([{ hotelId: hotel.id }]);
    const sent = (await api().get(`/api/v1/messages/${msg.id}`).set(auth(token))).body as GuestMessage;
    expect(sent.status).toBe('sent');
    expect(sent.counts.tvs).toBe(3);
    expect((await tvMessages('lobby')).some((m) => m.id === msg.id)).toBe(true);
  });

  it('withdraws and expires messages', async () => {
    const msg = (await send({ title: 'Fire drill at 11:00' }).expect(201)).body as GuestMessage;
    changed.length = 0;
    const withdrawn = (await api().post(`/api/v1/messages/${msg.id}/withdraw`).set(auth(token)).expect(200)).body as GuestMessage;
    expect(withdrawn).toMatchObject({ status: 'withdrawn', withdrawnBy: ADMIN.email });
    expect(changed).toEqual([{ hotelId: hotel.id }]);
    expect((await tvMessages('lobby')).some((m) => m.id === msg.id)).toBe(false);
    expect((await api().post(`/api/v1/messages/${msg.id}/withdraw`).set(auth(token))).status).toBe(409);

    const old = (await send({ title: 'Yesterday' }).expect(201)).body as GuestMessage;
    await db('guest_messages').where({ id: old.id }).update({ expires_at: new Date(Date.now() - 1000).toISOString() });
    expect(((await api().get(`/api/v1/messages/${old.id}`).set(auth(token))).body as GuestMessage).status).toBe('expired');
    expect((await tvMessages('lobby')).some((m) => m.id === old.id)).toBe(false);
    expect((await api().post(`/api/v1/messages/${old.id}/withdraw`).set(auth(token))).status).toBe(409);
    const expired = (await api().get(`/api/v1/messages?status=expired&hotelId=${hotel.id}`).set(auth(token))).body as Paginated<GuestMessage>;
    expect(expired.data.map((m) => m.id)).toEqual([old.id]);
  });
});

describe('emergency broadcasts and access', () => {
  let desk: string;
  let hotelBAdmin: string;

  beforeAll(async () => {
    const roles = (await api().get('/api/v1/roles').set(auth(token))).body.data as { id: string; key: string }[];
    const role = (key: string) => roles.find((r) => r.key === key)!.id;
    await api().post('/api/v1/users').set(auth(token))
      .send({ email: 'msg-desk@hotel.test', fullName: 'Desk', password: 'Strong-Password-9', roleIds: [role('front_desk')], mustChangePassword: false, allHotels: true, hotelIds: [] })
      .expect(201);
    await api().post('/api/v1/users').set(auth(token))
      .send({ email: 'msg-b@hotel.test', fullName: 'Hotel B admin', password: 'Strong-Password-9', roleIds: [role('hotel_admin')], mustChangePassword: false, allHotels: false, hotelIds: [hotelB.id] })
      .expect(201);
    desk = (await login(app, 'msg-desk@hotel.test', 'Strong-Password-9')).accessToken;
    hotelBAdmin = (await login(app, 'msg-b@hotel.test', 'Strong-Password-9')).accessToken;
  });

  it('lets only permitted staff send them, to every TV', async () => {
    const alarm = { kind: 'emergency' as const, title: 'Fire alarm', body: 'Leave the building by the nearest exit.', expiresInMinutes: 120 };
    expect((await send(alarm, desk)).status).toBe(403);
    expect((await send({ ...alarm, audience: 'occupied' })).status).toBe(422);
    const sent = (await send(alarm).expect(201)).body as GuestMessage;
    expect(sent).toMatchObject({ kind: 'emergency', counts: { tvs: 3 } });
    expect((await tvMessages('102')).find((m) => m.id === sent.id)?.kind).toBe('emergency');
    // Front desk can send messages but cannot end an emergency broadcast.
    expect((await send({ audience: 'rooms', roomIds: [rooms['102']!.id] }, desk)).status).toBe(201);
    expect((await api().post(`/api/v1/messages/${sent.id}/withdraw`).set(auth(desk))).status).toBe(403);
    await api().post(`/api/v1/messages/${sent.id}/withdraw`).set(auth(token)).expect(200);
  });

  it('keeps messages to the hotels staff manage', async () => {
    const list = (await api().get('/api/v1/messages').set(auth(hotelBAdmin)).expect(200)).body as Paginated<GuestMessage>;
    expect(list.data).toEqual([]);
    const any = (await api().get(`/api/v1/messages?hotelId=${hotel.id}`).set(auth(token))).body.data[0] as GuestMessage;
    expect((await api().get(`/api/v1/messages/${any.id}`).set(auth(hotelBAdmin))).status).toBe(404);
    expect((await api().get(`/api/v1/messages/${any.id}/recipients`).set(auth(hotelBAdmin))).status).toBe(404);
    expect((await api().post(`/api/v1/messages/${any.id}/withdraw`).set(auth(hotelBAdmin))).status).toBe(404);
    expect((await send({}, hotelBAdmin)).status).toBe(422);
    const tvB = await enroll(hotelB, 'msg-tv-b-000001', null, 'B lobby');
    expect((await api().post(`/api/v1/device/messages/${any.id}/read`).set(deviceAuth(tvB))).status).toBe(404);
  });

  it('keeps templates and audits every change', async () => {
    const body = { name: 'Late checkout', kind: 'message', title: 'Late checkout', body: 'Check out until 14:00 today, {guest}.', translations: { it: { title: 'Partenza posticipata', body: 'Fino alle 14:00.' } } };
    const t = (await api().post('/api/v1/messages/templates').set(auth(desk)).send(body).expect(201)).body as MessageTemplate;
    expect(t).toMatchObject({ name: 'Late checkout', updatedBy: 'msg-desk@hotel.test' });
    expect((await api().post('/api/v1/messages/templates').set(auth(token)).send({ ...body, name: 'late CHECKOUT' })).status).toBe(409);
    expect((await api().post('/api/v1/messages/templates').set(auth(desk)).send({ ...body, name: 'Evacuate', kind: 'emergency' })).status).toBe(403);
    const updated = (await api().put(`/api/v1/messages/templates/${t.id}`).set(auth(token)).send({ ...body, title: 'Late checkout approved' }).expect(200)).body as MessageTemplate;
    expect(updated.title).toBe('Late checkout approved');
    expect(((await api().get('/api/v1/messages/templates').set(auth(desk)).expect(200)).body as MessageTemplate[]).map((x) => x.name)).toEqual(['Late checkout']);
    await api().delete(`/api/v1/messages/templates/${t.id}`).set(auth(token)).expect(204);
    expect((await api().get('/api/v1/messages/templates').set(auth(token))).body).toEqual([]);

    const actions = ((await db('audit_logs').where('action', 'like', 'message%').select('action')) as { action: string }[]).map((a) => a.action);
    expect(new Set(actions)).toEqual(new Set(['message.send', 'message.schedule', 'message.withdraw', 'message_template.create', 'message_template.update', 'message_template.delete']));
  });
});
