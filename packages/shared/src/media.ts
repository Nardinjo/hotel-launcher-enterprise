/** Media library, playlists and the schedules that put them on hotel TVs (signage and screensaver). */

/** Audio is music for the welcome screen; playlists take images and videos only. */
export const MEDIA_KINDS = ['image', 'video', 'audio'] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

export const MEDIA_IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
/** MP4 (H.264/AAC) plays on every Android TV; WebM (VP9) on most. */
export const MEDIA_VIDEO_MIME_TYPES = ['video/mp4', 'video/webm'] as const;
/** MP3, AAC, M4A and Ogg; browsers name the same files in several ways. */
export const MEDIA_AUDIO_MIME_TYPES = ['audio/mpeg', 'audio/mp3', 'audio/aac', 'audio/mp4', 'audio/x-m4a', 'audio/ogg'] as const;
/**
 * Widths the server makes smaller copies of uploaded images in, for the web admin:
 * `/media/<file>?w=<width>` (WebP when the browser takes it). TVs get the full-size files.
 */
export const IMAGE_VARIANT_WIDTHS = [160, 320, 480, 960, 1440] as const;
export const MEDIA_IMAGE_MAX_BYTES = 25 * 1024 * 1024;
export const MEDIA_VIDEO_MAX_BYTES = 1024 * 1024 * 1024;
export const MEDIA_AUDIO_MAX_BYTES = 100 * 1024 * 1024;
/** Images are stored fitted inside this, the TV's screen size. */
export const MEDIA_IMAGE_SIZE = { width: 1920, height: 1080 } as const;

export const PLAYLIST_MAX_ITEMS = 100;
export const SLIDE_SECONDS = { min: 3, max: 600, default: 10 } as const;

export interface MediaAsset {
  id: string;
  name: string;
  kind: MediaKind;
  mimeType: string;
  width: number | null;
  height: number | null;
  /** Videos and music, when the file states it. */
  durationSeconds: number | null;
  sizeBytes: number;
  sha256: string;
  url: string;
  /** A small JPEG for images; null for videos and music. */
  thumbnailUrl: string | null;
  /** Playlists that use it. */
  playlistCount: number;
  uploadedBy: string | null;
  createdAt: string;
}

export interface PlaylistItem {
  assetId: string;
  /** How long an image shows. Videos play to the end and ignore it. */
  durationSeconds: number;
}

export interface PlaylistItemDetail extends PlaylistItem {
  asset: MediaAsset;
}

export interface Playlist {
  id: string;
  name: string;
  items: PlaylistItemDetail[];
  /** One pass through the playlist; null when a video's length is unknown. */
  totalSeconds: number | null;
  /** Schedules that play it, in hotels the user can see. */
  scheduleCount: number;
  updatedBy: string | null;
  updatedAt: string;
}

export interface PlaylistInput {
  name: string;
  items: PlaylistItem[];
}

export const MEDIA_PLACEMENTS = ['signage', 'screensaver'] as const;
/**
 * `signage`: plays full screen whenever the home screen is showing during the schedule (lobby and
 * restaurant screens). `screensaver`: plays after the home screen has sat idle for `idleMinutes`.
 * A remote key always returns to the home screen.
 */
export type MediaPlacement = (typeof MEDIA_PLACEMENTS)[number];

export const IDLE_MINUTES = { min: 1, max: 120, default: 5 } as const;
/** After a guest presses a key, signage waits this long on the home screen before it resumes. */
export const SIGNAGE_RESUME_MINUTES = 2;

export interface MediaScheduleInput {
  name: string;
  hotelId: string;
  playlistId: string;
  placement: MediaPlacement;
  /** TVs with any of these tags; empty for every TV of the hotel. */
  tags: string[];
  /** Hotel-local dates, YYYY-MM-DD; null for open-ended. */
  startDate: string | null;
  endDate: string | null;
  /** 0 = Sunday … 6 = Saturday. */
  daysOfWeek: number[];
  /** Hotel-local HH:mm. Equal times mean all day; a start after the end runs past midnight. */
  startTime: string;
  endTime: string;
  idleMinutes: number;
  /** When schedules overlap on a TV, the highest priority plays. */
  priority: number;
  enabled: boolean;
}

export interface MediaSchedule extends MediaScheduleInput {
  id: string;
  hotelName: string;
  hotelTimezone: string;
  playlistName: string;
  /** TVs it reaches now. */
  deviceCount: number;
  updatedBy: string | null;
  updatedAt: string;
}

/** What a TV gets in its configuration: its schedules with the files to play. */
export interface DeviceMediaItem {
  assetId: string;
  kind: MediaKind;
  url: string;
  sha256: string;
  sizeBytes: number;
  durationSeconds: number;
}

export interface DeviceMediaSchedule {
  id: string;
  placement: MediaPlacement;
  startDate: string | null;
  endDate: string | null;
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  idleMinutes: number;
  priority: number;
  items: DeviceMediaItem[];
}

export type ScheduleWindow = Pick<MediaScheduleInput, 'startDate' | 'endDate' | 'daysOfWeek' | 'startTime' | 'endTime'>;

/** A moment as the hotel's clock shows it. */
export interface LocalClock {
  date: string;
  /** 0 = Sunday. */
  day: number;
  /** Minutes since midnight. */
  minute: number;
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function localClock(timeZone: string, at: Date = new Date()): LocalClock {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, day: DAY_NAMES.indexOf(parts.weekday ?? ''), minute: Number(parts.hour) * 60 + Number(parts.minute) };
}

export const minuteOfDay = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

function previousDay(clock: LocalClock): LocalClock {
  const d = new Date(`${clock.date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return { date: d.toISOString().slice(0, 10), day: (clock.day + 6) % 7, minute: clock.minute + 24 * 60 };
}

const onDate = (w: ScheduleWindow, c: LocalClock) =>
  w.daysOfWeek.includes(c.day) && (!w.startDate || c.date >= w.startDate) && (!w.endDate || c.date <= w.endDate);

/**
 * Whether a schedule's window covers this moment. A window that runs past midnight belongs to the
 * day it starts on, so Friday 22:00–02:00 also covers Saturday 01:00. The Android launcher has the
 * same rules (MediaPlan.kt).
 */
export function inWindow(w: ScheduleWindow, c: LocalClock): boolean {
  const start = minuteOfDay(w.startTime);
  const end = minuteOfDay(w.endTime);
  if (start === end) return onDate(w, c);
  if (start < end) return onDate(w, c) && c.minute >= start && c.minute < end;
  if (onDate(w, c) && c.minute >= start) return true;
  const y = previousDay(c);
  return onDate(w, y) && c.minute < end;
}

/** The schedule that plays now for a placement: in its window, highest priority, then latest start date. */
export function activeSchedule<T extends ScheduleWindow & { placement: MediaPlacement; priority: number; enabled?: boolean }>(
  schedules: T[],
  placement: MediaPlacement,
  clock: LocalClock,
): T | null {
  let best: T | null = null;
  for (const s of schedules) {
    if (s.enabled === false || s.placement !== placement || !inWindow(s, clock)) continue;
    if (!best || s.priority > best.priority || (s.priority === best.priority && (s.startDate ?? '') > (best.startDate ?? ''))) best = s;
  }
  return best;
}
