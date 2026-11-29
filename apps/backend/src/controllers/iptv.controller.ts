import { sendRevalidatable } from '../utils/http-cache.js';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { CHANNEL_NUMBER_MAX, DEVICE_EPG_MAX_HOURS, LINEUP_MAX_CHANNELS, M3U_IMPORT_MODES, STREAM_URL_PATTERN } from '@hle/shared';
import { iptvService } from '../services/iptv.service.js';
import { parse } from '../utils/validation.js';
import { actorOf } from './user.controller.js';

const name = z.string().trim().min(1, 'Enter a name').max(120);
const description = z.string().trim().max(500);
const optionalText = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullable();

const channelFields = {
  number: z.number().int().min(1).max(CHANNEL_NUMBER_MAX),
  name: z.string().trim().min(1, 'Enter a channel name').max(120),
  streamUrl: z.string().trim().max(2048).regex(STREAM_URL_PATTERN, 'Use an http(s), udp, rtp, rtsp or rtmp address'),
  logoUrl: z.string().trim().max(2048).refine((v) => v === '' || /^https?:\/\/\S+$/i.test(v), 'Use an http(s) address').transform((v) => v || null).nullable(),
  category: z.string().trim().max(64),
  language: z.string().trim().toLowerCase().refine((v) => v === '' || /^[a-z]{2}$/.test(v), 'Use a two-letter language code').transform((v) => v || null).nullable(),
  epgId: optionalText(255),
  enabled: z.boolean(),
};
const createChannelSchema = z.object(channelFields).partial({ logoUrl: true, category: true, language: true, epgId: true, enabled: true }).strict();
const updateChannelSchema = z.object(channelFields).partial().strict();
const bulkSchema = z.object({ action: z.enum(['enable', 'disable', 'delete']), ids: z.array(z.uuid()).min(1).max(LINEUP_MAX_CHANNELS) }).strict();
const createSchema = z.object({ name, description: description.optional(), copyFromId: z.uuid().optional() }).strict();
const updateSchema = z.object({ name: name.optional(), description: description.optional() }).strict();
const hotelsSchema = z.object({ hotelIds: z.array(z.uuid()).max(1000) }).strict();
const importSchema = z.object({ mode: z.enum(M3U_IMPORT_MODES).default('merge'), dryRun: z.enum(['true', 'false']).default('false').transform((v) => v === 'true') });
const searchSchema = z.object({ search: z.string().trim().max(100).optional() });
const guideSchema = z.object({ from: z.iso.datetime({ offset: true }).optional(), hours: z.coerce.number().int().min(1).max(DEVICE_EPG_MAX_HOURS).default(6) });
const deviceGuideSchema = z.object({ hours: z.coerce.number().int().min(1).max(DEVICE_EPG_MAX_HOURS).default(24) });
const idParam = z.object({ id: z.uuid() });
const channelParam = z.object({ id: z.uuid(), channelId: z.uuid() });

/** A safe file name for Content-Disposition. */
const fileName = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'channels';

export const iptvController = {
  async list(req: Request, res: Response) {
    res.json(await iptvService.list(actorOf(req).hotelScope));
  },
  async get(req: Request, res: Response) {
    res.json(await iptvService.get(actorOf(req).hotelScope, parse(idParam, req.params).id));
  },
  async create(req: Request, res: Response) {
    res.status(201).json(await iptvService.create(actorOf(req), parse(createSchema, req.body)));
  },
  async update(req: Request, res: Response) {
    res.json(await iptvService.update(actorOf(req), parse(idParam, req.params).id, parse(updateSchema, req.body)));
  },
  async remove(req: Request, res: Response) {
    await iptvService.delete(actorOf(req), parse(idParam, req.params).id);
    res.status(204).end();
  },
  async setHotels(req: Request, res: Response) {
    res.json(await iptvService.setHotels(actorOf(req), parse(idParam, req.params).id, parse(hotelsSchema, req.body).hotelIds));
  },
  async channels(req: Request, res: Response) {
    res.json(await iptvService.channels(parse(idParam, req.params).id, parse(searchSchema, req.query).search || undefined));
  },
  async addChannel(req: Request, res: Response) {
    res.status(201).json(await iptvService.addChannel(actorOf(req), parse(idParam, req.params).id, parse(createChannelSchema, req.body)));
  },
  async updateChannel(req: Request, res: Response) {
    const p = parse(channelParam, req.params);
    res.json(await iptvService.updateChannel(actorOf(req), p.id, p.channelId, parse(updateChannelSchema, req.body)));
  },
  async bulk(req: Request, res: Response) {
    const id = parse(idParam, req.params).id;
    const { action, ids } = parse(bulkSchema, req.body);
    const affected = action === 'delete' ? await iptvService.deleteChannels(actorOf(req), id, ids) : await iptvService.setEnabled(actorOf(req), id, ids, action === 'enable');
    res.json({ affected });
  },
  async importM3u(req: Request, res: Response) {
    const id = parse(idParam, req.params).id;
    const opts = parse(importSchema, req.body ?? {});
    res.json(await iptvService.importM3u(actorOf(req), id, req.file!.buffer.toString('utf8'), opts.mode, opts.dryRun));
  },
  async exportM3u(req: Request, res: Response) {
    const { name: lineupName, body } = await iptvService.exportM3u(parse(idParam, req.params).id);
    res.setHeader('Content-Type', 'audio/x-mpegurl; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName(lineupName)}.m3u"`);
    res.send(body);
  },
  async importEpg(req: Request, res: Response) {
    const id = parse(idParam, req.params).id;
    res.json(await iptvService.importEpg(actorOf(req), id, req.file!.buffer, req.file!.originalname || 'guide.xml'));
  },
  async guide(req: Request, res: Response) {
    const id = parse(idParam, req.params).id;
    const q = parse(guideSchema, req.query);
    res.json(await iptvService.guide(id, q.from ? new Date(q.from) : new Date(), q.hours));
  },
  async deviceChannels(req: Request, res: Response) {
    sendRevalidatable(req, res, await iptvService.deviceChannels(req.deviceId!));
  },
  async deviceGuide(req: Request, res: Response) {
    // The window moves with the clock; the programmes in it are what the TV needs to have.
    sendRevalidatable(req, res, await iptvService.deviceGuide(req.deviceId!, parse(deviceGuideSchema, req.query).hours), ['from', 'to']);
  },
};
