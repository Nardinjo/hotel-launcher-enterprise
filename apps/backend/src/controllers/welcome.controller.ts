import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  ALARM_LIMITS,
  DEFAULT_WELCOME_SETTINGS,
  GUEST_LANGUAGES,
  INTRO_MODES,
  PACKAGE_NAME_PATTERN,
  TEMPERATURE_UNITS,
  WELCOME_LIMITS as LIMITS,
  WELCOME_SHOW_ON,
  WELCOME_TILE_KINDS,
  WIFI_SECURITY,
  isLinkUrl,
  type WelcomeScreenSettings,
} from '@hle/shared';
import { randomBytes } from 'node:crypto';
import { renderMissingPage, webPageService } from '../services/web-page.service.js';
import { welcomeService } from '../services/welcome.service.js';
import { weatherService } from '../services/weather.service.js';
import { parse } from '../utils/validation.js';
import { actorOf } from './user.controller.js';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 07:30');
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-31');
const language = z.string().regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/, 'Unknown language');
const translations = (max: number) => z.record(language, z.string().trim().max(max)).default({});
const localId = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'Invalid id');
const assetId = z.uuid().nullable();

const packageName = z.string().trim().max(150).regex(PACKAGE_NAME_PATTERN, 'Use an Android package name like com.netflix.ninja');
const meal = z.object({ enabled: z.boolean(), startTime: time, endTime: time, note: translations(LIMITS.itemDescription) }).strict();

const tileSchema = z
  .object({
    id: localId,
    kind: z.enum(WELCOME_TILE_KINDS),
    enabled: z.boolean(),
    title: translations(LIMITS.title),
    body: translations(LIMITS.text),
    imageAssetId: assetId,
    items: z
      .array(z.object({ name: translations(LIMITS.itemName), description: translations(LIMITS.itemDescription), price: z.string().trim().max(LIMITS.price) }).strict())
      .max(LIMITS.tileItems),
    links: z
      .array(
        z
          .object({
            id: localId,
            enabled: z.boolean(),
            label: translations(LIMITS.title),
            url: z.string().trim().max(LIMITS.url).refine(isLinkUrl, 'Use a web address starting with https://'),
          })
          .strict(),
      )
      .max(LIMITS.tileLinks)
      .default([])
      .refine((l) => new Set(l.map((x) => x.id)).size === l.length, 'QR codes need different ids'),
  })
  .strict();

const promotionSchema = z
  .object({
    id: localId,
    enabled: z.boolean(),
    title: translations(LIMITS.title),
    body: translations(LIMITS.text),
    imageAssetId: assetId,
    startDate: date.nullable(),
    endDate: date.nullable(),
    daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1, 'Choose at least one day').max(7).transform((d) => [...new Set(d)].sort()),
    startTime: time,
    endTime: time,
  })
  .strict()
  .refine((p) => !p.startDate || !p.endDate || p.endDate >= p.startDate, { message: 'The end date is before the start date', path: ['endDate'] })
  .refine((p) => Object.values(p.title).some((t) => t.trim()), { message: 'Give the promotion a title', path: ['title'] });

const seasonSchema = z
  .object({
    id: localId,
    enabled: z.boolean(),
    title: translations(LIMITS.title),
    message: translations(LIMITS.text),
    photoAssetId: assetId,
    startDate: date,
    endDate: date,
  })
  .strict()
  .refine((p) => p.endDate >= p.startDate, { message: 'The end date is before the start date', path: ['endDate'] });

export const settingsSchema = z
  .object({
    enabled: z.boolean(),
    showOn: z.enum(WELCOME_SHOW_ON),
    photoAssetId: assetId,
    showGuestName: z.boolean(),
    showRoomNumber: z.boolean(),
    wifi: z.object({ enabled: z.boolean(), showQr: z.boolean(), security: z.enum(WIFI_SECURITY) }).strict(),
    clock: z.object({ enabled: z.boolean() }).strict(),
    weather: z
      .object({
        enabled: z.boolean(),
        latitude: z.number().min(-90).max(90).nullable(),
        longitude: z.number().min(-180).max(180).nullable(),
        locationName: z.string().trim().max(LIMITS.location),
        unit: z.enum(TEMPERATURE_UNITS),
      })
      .strict()
      .refine((w) => (w.latitude === null) === (w.longitude === null), { message: 'Set both latitude and longitude', path: ['latitude'] })
      .refine((w) => !w.enabled || w.latitude !== null, { message: 'Choose a location for the weather', path: ['latitude'] }),
    checkOut: z.object({ enabled: z.boolean() }).strict(),
    breakfast: meal,
    lunch: meal,
    dinner: meal,
    reception: z
      .object({
        enabled: z.boolean(),
        phone: z.string().trim().max(LIMITS.phone).regex(/^[0-9+()\-. /]*$/, 'Use digits, spaces and + ( ) - . / only'),
        extension: z.string().trim().max(LIMITS.extension),
        callButton: z.boolean(),
      })
      .strict(),
    tiles: z
      .array(tileSchema)
      .max(LIMITS.tiles)
      .refine((t) => new Set(t.map((x) => x.id)).size === t.length, 'Tiles need different ids')
      .refine((t) => t.every((x) => x.kind !== 'custom' || Object.values(x.title).some((v) => v.trim())), 'Give every custom tile a title'),
    promotions: z.array(promotionSchema).max(LIMITS.promotions).refine((p) => new Set(p.map((x) => x.id)).size === p.length, 'Promotions need different ids'),
    intro: z
      .object({
        mode: z.enum(INTRO_MODES),
        videoAssetId: assetId,
        musicAssetId: assetId,
        volumePercent: z.number().int().min(0).max(100),
        maxSeconds: z.number().int().min(LIMITS.introSeconds.min).max(LIMITS.introSeconds.max),
      })
      .strict()
      .refine((i) => i.mode !== 'video' || i.videoAssetId, { message: 'Choose a video', path: ['videoAssetId'] })
      .refine((i) => i.mode !== 'music' || i.musicAssetId, { message: 'Choose a music file', path: ['musicAssetId'] }),
    languageSwitcher: z.object({ enabled: z.boolean() }).strict(),
    alarm: z
      .object({
        enabled: z.boolean(),
        soundAssetId: assetId,
        volumePercent: z.number().int().min(0).max(100),
        snoozeMinutes: z.number().int().min(ALARM_LIMITS.snoozeMinutes.min).max(ALARM_LIMITS.snoozeMinutes.max),
        ringMinutes: z.number().int().min(ALARM_LIMITS.ringMinutes.min).max(ALARM_LIMITS.ringMinutes.max),
      })
      .strict(),
    streaming: z
      .object({
        enabled: z.boolean(),
        apps: z
          .array(z.object({ packageName, label: z.string().trim().max(LIMITS.title) }).strict())
          .max(40)
          .refine((a) => new Set(a.map((x) => x.packageName)).size === a.length, 'Each app only once'),
        showOtherApps: z.boolean(),
        hiddenPackages: z.array(packageName).max(100).transform((p) => [...new Set(p)]),
      })
      .strict(),
    // Added after 1.1.9: clients that do not send them keep the defaults.
    opening: z
      .object({
        enabled: z.boolean(),
        tagline: translations(LIMITS.tagline),
        seconds: z.number().int().min(LIMITS.openingSeconds.min).max(LIMITS.openingSeconds.max),
      })
      .strict()
      .default(DEFAULT_WELCOME_SETTINGS.opening),
    cast: z.object({ enabled: z.boolean() }).strict().default(DEFAULT_WELCOME_SETTINGS.cast),
    // Added after 1.2.0, the same way.
    returning: z
      .object({ enabled: z.boolean(), title: translations(LIMITS.title), message: translations(LIMITS.text) })
      .strict()
      .default(DEFAULT_WELCOME_SETTINGS.returning),
    seasons: z
      .array(seasonSchema)
      .max(LIMITS.seasons)
      .default([])
      .refine((p) => new Set(p.map((x) => x.id)).size === p.length, 'Seasonal welcomes need different ids'),
  })
  .strict() satisfies z.ZodType<WelcomeScreenSettings, unknown>;

const hotelParam = z.object({ hotelId: z.uuid() });
const webPageQuery = z.object({ room: z.string().max(40).optional().catch(undefined), lang: z.string().max(20).optional().catch(undefined) });
const weatherQuery = z.object({
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  unit: z.enum(TEMPERATURE_UNITS).default('celsius'),
});
const geocodeQuery = z.object({
  q: z.string().trim().min(2, 'Type at least 2 letters').max(100),
  language: z.string().refine((l) => l in GUEST_LANGUAGES).default('en'),
});

export const welcomeController = {
  async get(req: Request, res: Response) {
    res.json(await welcomeService.get(actorOf(req).hotelScope, parse(hotelParam, req.params).hotelId));
  },
  async update(req: Request, res: Response) {
    res.json(await welcomeService.update(actorOf(req), parse(hotelParam, req.params).hotelId, parse(settingsSchema, req.body)));
  },
  /** Weather for a place, for the web admin preview before the location is saved. */
  async weather(req: Request, res: Response) {
    const q = parse(weatherQuery, req.query);
    res.json(await weatherService.current(q.latitude, q.longitude, q.unit));
  },
  async geocode(req: Request, res: Response) {
    const q = parse(geocodeQuery, req.query);
    res.json(await weatherService.geocode(q.q, q.language));
  },

  /** Creates or renews the web welcome page link for Samsung and LG hotel TVs. */
  async renewWebPage(req: Request, res: Response) {
    res.json(await webPageService.renew(actorOf(req), parse(hotelParam, req.params).hotelId));
  },
  async removeWebPage(req: Request, res: Response) {
    res.json(await webPageService.remove(actorOf(req), parse(hotelParam, req.params).hotelId));
  },

  /** The public web welcome page (`/tv/:key`), opened by Samsung and LG hotel TVs at power-on. */
  async webPage(req: Request, res: Response) {
    const nonce = randomBytes(16).toString('base64');
    const query = parse(webPageQuery, req.query);
    const html = await webPageService.page(String(req.params.key ?? ''), query, nonce);
    // Inline style and script with a nonce; 'unsafe-inline' is only for old TV browsers that ignore nonces.
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'none'; img-src 'self' data:; style-src 'self' 'nonce-${nonce}' 'unsafe-inline'; script-src 'nonce-${nonce}' 'unsafe-inline'; connect-src 'self'; frame-ancestors *`,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.status(html ? 200 : 404).type('html').send(html ?? renderMissingPage());
  },

  // ---- TVs ----

  /** 204 when the hotel shows no weather. */
  async deviceWeather(req: Request, res: Response) {
    const report = await welcomeService.weatherForHotel(req.device?.hotel_id ?? null);
    if (!report) res.status(204).end();
    else res.json(report);
  },
  async deviceReceptionCall(req: Request, res: Response) {
    res.json(await welcomeService.receptionCall(req.deviceId!));
  },
};
