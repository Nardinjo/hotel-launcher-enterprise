/**
 * IPTV: channel lineups shared by hotels, imported from M3U playlists, with an XMLTV programme guide.
 * A hotel uses one lineup; its TVs get the enabled channels in channel-number order.
 */

/** Stream addresses the launcher's player can open: HLS/DASH/progressive over HTTP, multicast, RTSP, RTMP. */
export const STREAM_URL_PATTERN = /^(https?|udp|rtp|rtsp|rtmp):\/\/[^\s]+$/i;
export const CHANNEL_NUMBER_MAX = 9999;
export const LINEUP_MAX_CHANNELS = 2000;
export const M3U_MAX_BYTES = 5 * 1024 * 1024;
export const XMLTV_MAX_BYTES = 100 * 1024 * 1024;
/** Programmes are kept from a day ago to this many days ahead. */
export const EPG_DAYS_AHEAD = 14;
/** Longest guide window a TV can ask for. */
export const DEVICE_EPG_MAX_HOURS = 48;

export interface ChannelLineup {
  id: string;
  name: string;
  description: string;
  /** Goes up on every change; TVs reload their channel list when it changes. */
  version: number;
  channelCount: number;
  enabledCount: number;
  hotels: { id: string; name: string }[];
  epg: EpgStatus | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EpgStatus {
  importedAt: string;
  sourceName: string;
  programmes: number;
  /** Channels of the lineup with at least one programme. */
  channelsWithGuide: number;
  /** First and last programme times currently stored. */
  from: string | null;
  to: string | null;
}

export interface Channel {
  id: string;
  lineupId: string;
  number: number;
  name: string;
  streamUrl: string;
  logoUrl: string | null;
  category: string;
  /** ISO 639-1 code, e.g. "en". */
  language: string | null;
  /** Matches `channel` ids in the XMLTV guide (M3U tvg-id). */
  epgId: string | null;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ChannelInput {
  number: number;
  name: string;
  streamUrl: string;
  logoUrl?: string | null;
  category?: string;
  language?: string | null;
  epgId?: string | null;
  enabled?: boolean;
}

export interface CreateLineupRequest {
  name: string;
  description?: string;
  copyFromId?: string;
}

/** merge keeps channels the playlist does not mention; replace removes them. */
export const M3U_IMPORT_MODES = ['merge', 'replace'] as const;
export type M3uImportMode = (typeof M3U_IMPORT_MODES)[number];

export interface M3uIssue {
  /** 1-based line of the #EXTINF entry. */
  line: number;
  message: string;
}

export interface M3uImportResult {
  dryRun: boolean;
  applied: boolean;
  /** Channels found in the playlist. */
  channels: number;
  created: number;
  updated: number;
  /** Channels removed because the playlist replaced the lineup. */
  removed: number;
  /** Channels given a number because the playlist had none or a duplicate. */
  renumbered: number;
  errors: M3uIssue[];
}

export interface EpgImportResult {
  programmes: number;
  channelsWithGuide: number;
  /** XMLTV channel ids with programmes that no channel of the lineup uses. */
  unmatchedEpgIds: string[];
  from: string | null;
  to: string | null;
}

export interface Programme {
  channelId: string;
  title: string;
  description: string;
  category: string;
  start: string;
  end: string;
}

/** What a TV gets from GET /device/channels. */
export interface DeviceChannelList {
  lineupId: string | null;
  version: number;
  channels: { id: string; number: number; name: string; streamUrl: string; logoUrl: string | null; category: string; language: string | null }[];
}

/** Programmes for a window of time, for the admin guide view and GET /device/epg. */
export interface Guide {
  lineupId: string | null;
  from: string;
  to: string;
  programmes: Programme[];
}
