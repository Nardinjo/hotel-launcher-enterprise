import type { Request, Response } from 'express';
import { z } from 'zod';
import { ROOM_STATUSES } from '@hle/shared';
import { HOTEL_SORT_COLUMNS } from '../repositories/hotel.repository.js';
import { ROOM_SORT_COLUMNS } from '../repositories/room.repository.js';
import { enrollmentService } from '../services/enrollment.service.js';
import { hotelService } from '../services/hotel.service.js';
import { roomService } from '../services/room.service.js';
import { listQuerySchema } from '../utils/pagination.js';
import { parse } from '../utils/validation.js';
import { actorOf } from './user.controller.js';

const keys = <T extends object>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];

const hotelId = z.object({ hotelId: z.uuid() });
const roomParams = z.object({ hotelId: z.uuid(), roomId: z.uuid() });
const tokenParams = z.object({ hotelId: z.uuid(), tokenId: z.uuid() });

const hotelFields = {
  code: z.string().trim().regex(/^[A-Za-z0-9_-]{2,32}$/, 'Use 2-32 letters, digits, dashes or underscores'),
  name: z.string().trim().min(1).max(160),
  timezone: z.string().trim().min(1).max(64),
  addressLine: z.string().trim().max(255),
  city: z.string().trim().max(120),
  country: z.string().trim().regex(/^[A-Z]{2}$/, 'Use a two-letter ISO country code').nullable(),
  phone: z.string().trim().max(40),
  email: z.union([z.email().max(254), z.literal('')]),
  defaultLanguage: z.string().trim().regex(/^[a-z]{2}(-[A-Z]{2})?$/, 'Use a language code such as en or en-GB'),
  status: z.enum(['active', 'inactive']),
  notes: z.string().max(5000),
};
const createHotel = z.object(hotelFields).partial().required({ code: true, name: true, timezone: true });
const updateHotel = z.object(hotelFields).partial().strict();
const listHotels = listQuerySchema(keys(HOTEL_SORT_COLUMNS), 'name').extend({ status: z.enum(['active', 'inactive']).optional() });

const roomFields = {
  number: z.string().trim().min(1).max(32),
  floor: z.string().trim().max(16),
  roomType: z.string().trim().max(64),
  status: z.enum(ROOM_STATUSES),
  occupied: z.boolean(),
  notes: z.string().max(5000),
};
const createRoom = z.object(roomFields).partial().required({ number: true });
const updateRoom = z.object(roomFields).partial().strict();
const listRooms = listQuerySchema(keys(ROOM_SORT_COLUMNS), 'number').extend({
  status: z.enum(ROOM_STATUSES).optional(),
  occupied: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  floor: z.string().max(16).optional(),
});

const createEnrollment = z.object({
  label: z.string().trim().max(120).optional(),
  maxUses: z.number().int().min(1).max(10_000).default(50),
  expiresInHours: z.number().int().min(1).max(24 * 90).default(72),
});

export const hotelController = {
  async list(req: Request, res: Response) {
    const q = parse(listHotels, req.query);
    res.json(await hotelService.list(actorOf(req).hotelScope, { search: q.search, status: q.status }, q, q.sort, q.order));
  },
  async get(req: Request, res: Response) {
    res.json(await hotelService.get(actorOf(req).hotelScope, parse(hotelId, req.params).hotelId));
  },
  async create(req: Request, res: Response) {
    res.status(201).json(await hotelService.create(actorOf(req), parse(createHotel, req.body)));
  },
  async update(req: Request, res: Response) {
    res.json(await hotelService.update(actorOf(req), parse(hotelId, req.params).hotelId, parse(updateHotel, req.body)));
  },
  async remove(req: Request, res: Response) {
    await hotelService.delete(actorOf(req), parse(hotelId, req.params).hotelId);
    res.status(204).end();
  },

  async listRooms(req: Request, res: Response) {
    const q = parse(listRooms, req.query);
    const { hotelId: id } = parse(hotelId, req.params);
    res.json(await roomService.list(actorOf(req).hotelScope, id, { search: q.search, status: q.status, occupied: q.occupied, floor: q.floor }, q, q.sort, q.order));
  },
  async getRoom(req: Request, res: Response) {
    const p = parse(roomParams, req.params);
    res.json(await roomService.get(actorOf(req).hotelScope, p.hotelId, p.roomId));
  },
  async createRoom(req: Request, res: Response) {
    res.status(201).json(await roomService.create(actorOf(req), parse(hotelId, req.params).hotelId, parse(createRoom, req.body)));
  },
  async updateRoom(req: Request, res: Response) {
    const p = parse(roomParams, req.params);
    res.json(await roomService.update(actorOf(req), p.hotelId, p.roomId, parse(updateRoom, req.body)));
  },
  async removeRoom(req: Request, res: Response) {
    const p = parse(roomParams, req.params);
    await roomService.delete(actorOf(req), p.hotelId, p.roomId);
    res.status(204).end();
  },

  async listEnrollment(req: Request, res: Response) {
    res.json({ data: await enrollmentService.list(actorOf(req).hotelScope, parse(hotelId, req.params).hotelId) });
  },
  async createEnrollment(req: Request, res: Response) {
    res.status(201).json(await enrollmentService.create(actorOf(req), parse(hotelId, req.params).hotelId, parse(createEnrollment, req.body)));
  },
  async revokeEnrollment(req: Request, res: Response) {
    const p = parse(tokenParams, req.params);
    await enrollmentService.revoke(actorOf(req), p.hotelId, p.tokenId);
    res.status(204).end();
  },
};
