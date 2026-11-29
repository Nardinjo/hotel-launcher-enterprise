/** Phase 14: messages from hotel staff to guest TVs, emergency broadcasts and reusable templates. */

export const MESSAGE_KINDS = ['message', 'emergency'] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

/** Who in the hotel gets a message. */
export const MESSAGE_AUDIENCES = ['all', 'occupied', 'floors', 'rooms'] as const;
export type MessageAudience = (typeof MESSAGE_AUDIENCES)[number];

export const MESSAGE_TITLE_MAX = 80;
export const MESSAGE_BODY_MAX = 1000;
/** Rooms or floors one message can name. */
export const MESSAGE_TARGETS_MAX = 500;
/** How long a message stays on TVs, in minutes. */
export const MESSAGE_EXPIRY_MINUTES = { min: 15, max: 30 * 24 * 60, message: 24 * 60, emergency: 2 * 60 } as const;
/** A message can be scheduled this far ahead. */
export const MESSAGE_SCHEDULE_MAX_DAYS = 90;

/** Words replaced on each TV: the checked-in guest's name and the room number. */
/** Language codes for translations, as hotels use them. */
export const MESSAGE_LANGUAGE_PATTERN = /^[a-z]{2}(-[A-Z]{2})?$/;

export const MESSAGE_PLACEHOLDERS = ['{guest}', '{room}'] as const;

export interface MessageText {
  title: string;
  body: string;
}

export interface MessageContent extends MessageText {
  kind: MessageKind;
  /** The same text in other languages, keyed by language code (en, fr, en-GB). The base text is for every other guest. */
  translations: Record<string, MessageText>;
}

export interface MessageInput extends MessageContent {
  hotelId: string;
  audience: MessageAudience;
  /** Room ids for `rooms`, floor names for `floors`; empty otherwise. */
  roomIds: string[];
  floors: string[];
  /** ISO time to send; null sends now. */
  sendAt: string | null;
  /** Minutes the message stays on TVs after it is sent. */
  expiresInMinutes: number;
}

/** scheduled → sent; sent messages become expired by time, or withdrawn by staff. */
export type MessageStatus = 'scheduled' | 'sent' | 'expired' | 'withdrawn';

export interface MessageCounts {
  /** TVs it was sent to. */
  tvs: number;
  delivered: number;
  read: number;
  /** Rooms it named that have no TV. */
  roomsWithoutTv: number;
}

export interface GuestMessage extends MessageContent {
  id: string;
  hotelId: string;
  hotelName: string;
  audience: MessageAudience;
  roomIds: string[];
  floors: string[];
  /** "All TVs", "Occupied rooms", "Floors 2, 3", "Rooms 101, 102". */
  audienceLabel: string;
  status: MessageStatus;
  sendAt: string | null;
  sentAt: string | null;
  expiresAt: string;
  withdrawnAt: string | null;
  withdrawnBy: string | null;
  createdBy: string | null;
  createdAt: string;
  counts: MessageCounts;
}

export interface MessageRecipient {
  deviceId: string;
  deviceName: string;
  deviceStatus: 'online' | 'warning' | 'offline';
  roomNumber: string | null;
  /** The guest it was sent to, when the room had one. */
  guestName: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  /** The guest it was sent to has checked out, so the TV no longer shows it. */
  checkedOut: boolean;
}

export interface MessageListParams {
  hotelId?: string;
  status?: MessageStatus;
  page?: number;
  pageSize?: number;
}

export interface MessageTemplate extends MessageContent {
  id: string;
  name: string;
  updatedBy: string | null;
  updatedAt: string;
}

export interface MessageTemplateInput extends MessageContent {
  name: string;
}

/** A message as one TV shows it, in its guest's language with the placeholders filled in. */
export interface DeviceMessage {
  id: string;
  kind: MessageKind;
  title: string;
  body: string;
  sentAt: string;
  expiresAt: string;
  read: boolean;
}

/**
 * The text for a guest: their language, then the hotel's default language, then the base text;
 * `{guest}` and `{room}` filled in.
 */
export function renderMessage(m: MessageContent, languages: (string | null | undefined)[], values: { guest: string | null; room: string | null }): MessageText {
  // "en-GB" also matches a translation for "en".
  const candidates = languages.flatMap((l) => (l ? [l, l.split('-')[0]!] : []));
  const lang = candidates.find((l) => !!m.translations[l]);
  const text = lang ? m.translations[lang]! : m;
  const fill = (s: string) => s.replaceAll('{guest}', values.guest ?? 'Guest').replaceAll('{room}', values.room ?? '').replace(/[ \t]{2,}/g, ' ').trim();
  return { title: fill(text.title), body: fill(text.body) };
}

/** Status of a stored message at a moment. */
export function messageStatus(m: { status: 'scheduled' | 'sent' | 'withdrawn'; expiresAt: string }, at: Date = new Date()): MessageStatus {
  if (m.status === 'sent' && Date.parse(m.expiresAt) <= at.getTime()) return 'expired';
  return m.status;
}
