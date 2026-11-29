import {
  inWindow, localClock, minuteOfDay, MEDIA_AUDIO_MAX_BYTES, MEDIA_AUDIO_MIME_TYPES, MEDIA_IMAGE_MAX_BYTES, MEDIA_IMAGE_MIME_TYPES, MEDIA_VIDEO_MAX_BYTES, MEDIA_VIDEO_MIME_TYPES,
  type MediaPlacement, type MediaSchedule, type PlaylistItemDetail, type ScheduleWindow,
} from '@hle/shared';
import { formatBytes } from './format';

export const PLACEMENT_LABELS: Record<MediaPlacement, string> = { signage: 'Signage', screensaver: 'Screensaver' };
export const PLACEMENT_HELP: Record<MediaPlacement, string> = {
  signage: 'Plays full screen whenever the home screen is showing in its hours, for lobby, restaurant and spa screens.',
  screensaver: 'Plays after the home screen has been left alone for a few minutes, muted. Guests return with any key.',
};

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

/** 75 → "1 min 15 s"; null → "—". */
export function formatSeconds(seconds: number | null): string {
  if (seconds === null) return '—';
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  if (!m) return `${s} s`;
  return s ? `${m} min ${s} s` : `${m} min`;
}

/** "Mon–Fri", "Every day", "Sat, Sun". */
export function daysText(days: number[]): string {
  const set = new Set(days);
  if (set.size === 7) return 'Every day';
  const ordered = WEEKDAY_ORDER.filter((d) => set.has(d));
  if (ordered.length === 5 && [1, 2, 3, 4, 5].every((d) => set.has(d))) return 'Mon–Fri';
  if (ordered.length === 2 && set.has(6) && set.has(0)) return 'Weekends';
  return ordered.map((d) => DAYS[d]).join(', ');
}

/** "Every day, all day" / "Mon–Fri, 22:00–02:00 (overnight)" / "… from 1 Dec to 24 Dec 2026". */
export function windowText(w: ScheduleWindow): string {
  const start = minuteOfDay(w.startTime);
  const end = minuteOfDay(w.endTime);
  const hours = start === end ? 'all day' : `${w.startTime}–${w.endTime}${start > end ? ' (overnight)' : ''}`;
  const dates = w.startDate && w.endDate ? `, ${w.startDate} to ${w.endDate}` : w.startDate ? `, from ${w.startDate}` : w.endDate ? `, until ${w.endDate}` : '';
  return `${daysText(w.daysOfWeek)}, ${hours}${dates}`;
}

export type ScheduleState = 'disabled' | 'ended' | 'upcoming' | 'on' | 'overridden' | 'waiting';

export const STATE_LABELS: Record<ScheduleState, string> = {
  disabled: 'Turned off',
  ended: 'Ended',
  upcoming: 'Starts later',
  on: 'On now',
  overridden: 'Overridden',
  waiting: 'Outside its hours',
};

/** Whether two schedules can reach the same TV: either covers every TV, or they share a tag. */
const overlap = (a: Pick<MediaSchedule, 'tags'>, b: Pick<MediaSchedule, 'tags'>) => !a.tags.length || !b.tags.length || a.tags.some((t) => b.tags.includes(t));

/**
 * Where a schedule stands now, on its hotel's clock. "Overridden" means another schedule of the
 * same hotel and placement that can reach the same TVs is on now with a higher priority, as TVs
 * decide (see activeSchedule in the shared package).
 */
export function scheduleState(s: MediaSchedule, all: MediaSchedule[], at: Date = new Date()): { state: ScheduleState; by?: MediaSchedule } {
  if (!s.enabled) return { state: 'disabled' };
  const clock = localClock(s.hotelTimezone, at);
  if (s.endDate && clock.date > s.endDate && !inWindow(s, clock)) return { state: 'ended' };
  if (s.startDate && clock.date < s.startDate) return { state: 'upcoming' };
  if (!inWindow(s, clock)) return { state: 'waiting' };
  const winner = all
    .filter((o) => o.id !== s.id && o.enabled && o.hotelId === s.hotelId && o.placement === s.placement && overlap(o, s) && inWindow(o, clock))
    .find((o) => o.priority > s.priority || (o.priority === s.priority && (o.startDate ?? '') > (s.startDate ?? '')));
  return winner ? { state: 'overridden', by: winner } : { state: 'on' };
}

/** Why a file cannot be uploaded, checked before sending it; null when it can. */
export function fileProblem(f: { name: string; type: string; size: number }): string | null {
  const image = (MEDIA_IMAGE_MIME_TYPES as readonly string[]).includes(f.type);
  const video = (MEDIA_VIDEO_MIME_TYPES as readonly string[]).includes(f.type);
  const audio = (MEDIA_AUDIO_MIME_TYPES as readonly string[]).includes(f.type);
  if (!image && !video && !audio) return `${f.name}: use PNG, JPEG or WebP images, MP4 or WebM videos, or MP3, M4A, AAC or Ogg music.`;
  const max = image ? MEDIA_IMAGE_MAX_BYTES : audio ? MEDIA_AUDIO_MAX_BYTES : MEDIA_VIDEO_MAX_BYTES;
  if (f.size > max) return `${f.name} is larger than ${formatBytes(max)}.`;
  return null;
}


/** One pass through the items; null when a video's length is unknown. */
export function totalSeconds(items: PlaylistItemDetail[]): number | null {
  let total = 0;
  for (const i of items) {
    if (i.asset.kind === 'video') {
      if (i.asset.durationSeconds === null) return null;
      total += i.asset.durationSeconds;
    } else total += i.durationSeconds;
  }
  return Math.round(total);
}

export function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}
