import { CHANNEL_NUMBER_MAX, STREAM_URL_PATTERN, type M3uIssue } from '@hle/shared';

export interface PlaylistChannel {
  line: number;
  /** From tvg-chno, when it is a valid channel number. */
  number: number | null;
  name: string;
  streamUrl: string;
  logoUrl: string | null;
  category: string;
  language: string | null;
  epgId: string | null;
}

const LANGUAGE_CODES = ['en', 'fr', 'de', 'it', 'es', 'pt', 'nl', 'ar', 'sq', 'tr', 'ru', 'uk', 'pl', 'cs', 'sk', 'hu', 'ro', 'bg', 'sr', 'hr', 'sl', 'el', 'sv', 'da', 'no', 'fi', 'he', 'fa', 'hi', 'ur', 'zh', 'ja', 'ko', 'th', 'vi', 'id', 'ms'];
const LANGUAGE_BY_NAME = (() => {
  const names = new Intl.DisplayNames(['en'], { type: 'language' });
  return new Map(LANGUAGE_CODES.map((c) => [names.of(c)!.toLowerCase(), c]));
})();

/** "en", "eng"-style codes pass through; English language names ("German") map to their code. */
export function languageCode(value: string | undefined): string | null {
  const v = value?.trim().toLowerCase();
  if (!v) return null;
  if (/^[a-z]{2}$/.test(v)) return v;
  return LANGUAGE_BY_NAME.get(v.split(/[;,]/)[0]!.trim()) ?? null;
}

const ATTRIBUTE = /([A-Za-z0-9_-]+)="([^"]*)"/g;

/** Splits `-1 tvg-id="a,b" group-title="x",Channel name` at the first comma outside quotes. */
function splitInfo(rest: string): [string, string] {
  let quoted = false;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '"') quoted = !quoted;
    else if (rest[i] === ',' && !quoted) return [rest.slice(0, i), rest.slice(i + 1)];
  }
  return [rest, ''];
}

const httpUrl = (v: string | undefined) => (v && /^https?:\/\/\S+$/i.test(v.trim()) && v.trim().length <= 2048 ? v.trim() : null);

/**
 * Parses an extended M3U playlist (#EXTINF entries with tvg-* attributes, as IPTV providers ship
 * them). Entries that can't become a channel are reported with their line number.
 */
export function parseM3u(text: string): { channels: PlaylistChannel[]; errors: M3uIssue[] } {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  const channels: PlaylistChannel[] = [];
  const errors: M3uIssue[] = [];
  if (!lines.some((l) => l.trim().startsWith('#EXTINF'))) {
    return { channels, errors: [{ line: 1, message: 'No #EXTINF entries found. Is this an M3U playlist?' }] };
  }
  let pending: (Omit<PlaylistChannel, 'streamUrl'> & { group: string | null }) | null = null;
  lines.forEach((raw, index) => {
    const line = raw.trim();
    const no = index + 1;
    if (!line) return;
    if (line.startsWith('#EXTINF')) {
      if (pending) errors.push({ line: pending.line, message: `"${pending.name}" has no stream address` });
      const [info, title] = splitInfo(line.slice(line.indexOf(':') + 1));
      const attrs = Object.fromEntries([...info.matchAll(ATTRIBUTE)].map((m) => [m[1]!.toLowerCase(), m[2]!.trim()]));
      const name = (title.trim() || attrs['tvg-name'] || '').slice(0, 120);
      const chno = Number(attrs['tvg-chno'] ?? attrs['channel-number'] ?? attrs['tvg-num']);
      pending = {
        line: no,
        number: Number.isInteger(chno) && chno >= 1 && chno <= CHANNEL_NUMBER_MAX ? chno : null,
        name,
        logoUrl: httpUrl(attrs['tvg-logo']),
        category: (attrs['group-title'] ?? '').slice(0, 64),
        language: languageCode(attrs['tvg-language']),
        epgId: attrs['tvg-id'] ? attrs['tvg-id'].slice(0, 255) : null,
        group: null,
      };
      return;
    }
    if (line.startsWith('#EXTGRP:')) {
      if (pending && !pending.category) pending.category = line.slice(8).trim().slice(0, 64);
      return;
    }
    if (line.startsWith('#')) return;
    if (!pending) {
      errors.push({ line: no, message: 'Stream address without an #EXTINF line before it' });
      return;
    }
    const entry = pending;
    pending = null;
    if (!entry.name) errors.push({ line: entry.line, message: 'The channel has no name' });
    else if (!STREAM_URL_PATTERN.test(line) || line.length > 2048) errors.push({ line: entry.line, message: `"${entry.name}": unsupported stream address ${line.slice(0, 80)}` });
    else channels.push({ line: entry.line, number: entry.number, name: entry.name, streamUrl: line, logoUrl: entry.logoUrl, category: entry.category, language: entry.language, epgId: entry.epgId });
  });
  if (pending) errors.push({ line: (pending as PlaylistChannel).line, message: `"${(pending as PlaylistChannel).name}" has no stream address` });
  return { channels, errors };
}

const attr = (name: string, value: string | null | number) => (value === null || value === '' ? '' : ` ${name}="${String(value).replace(/"/g, "'")}"`);

/** Writes channels as an extended M3U playlist that parseM3u (and common players) read back. */
export function toM3u(channels: { number: number; name: string; streamUrl: string; logoUrl: string | null; category: string; language: string | null; epgId: string | null }[]): string {
  const out = ['#EXTM3U'];
  for (const c of channels) {
    out.push(`#EXTINF:-1${attr('tvg-id', c.epgId)}${attr('tvg-chno', c.number)}${attr('tvg-logo', c.logoUrl)}${attr('tvg-language', c.language)}${attr('group-title', c.category)},${c.name.replace(/[\r\n]/g, ' ')}`);
    out.push(c.streamUrl);
  }
  return out.join('\n') + '\n';
}
