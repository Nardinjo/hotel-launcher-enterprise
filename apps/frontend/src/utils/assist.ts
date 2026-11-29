import type { AssistEndReason, AssistKey, AssistReach, AssistSession } from '@hle/shared';

export const END_REASON_LABELS: Record<AssistEndReason, string> = {
  ended_by_staff: 'Ended by staff',
  declined: 'The guest declined',
  consent_timeout: 'The guest did not answer',
  tv_disconnected: 'The TV disconnected',
  tv_unreachable: 'The TV did not respond',
  time_limit: 'Reached the time limit',
  ended_on_tv: 'Ended on the TV',
};

export function sessionStatusLabel(s: Pick<AssistSession, 'status' | 'endReason'>): string {
  if (s.status === 'waiting_consent') return 'Waiting for the guest';
  if (s.status === 'active') return 'Live';
  return s.endReason ? END_REASON_LABELS[s.endReason] : 'Ended';
}

/** Where the TV's sharing stops short, in words staff can act on. */
export function reachNotes(capabilities: AssistSession['capabilities']): string[] {
  if (!capabilities) return [];
  const notes: string[] = [];
  const what = (r: AssistReach, full: string, launcher: string) => (r === 'none' ? `${full} is not available right now.` : r === 'launcher' ? launcher : null);
  const screen = what(capabilities.screen, 'The screen', "You see the hotel's own screens only. When the guest opens another app, the picture pauses.");
  const keys = what(capabilities.keys, 'The remote', "The remote works on the hotel's own screens only; volume and Home work everywhere.");
  if (screen) notes.push(screen);
  if (keys) notes.push(keys);
  if (capabilities.screen === 'launcher' || capabilities.keys === 'launcher') {
    notes.push('Turn on the Hotel Launcher assistance service on the TV to reach every app (see the TV provisioning guide).');
  }
  return notes;
}

/** Keyboard shortcuts for the virtual remote, by KeyboardEvent.key. */
export const KEYBOARD_KEYS: Record<string, AssistKey> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Enter: 'ok',
  Backspace: 'back',
  Escape: 'back',
  h: 'home',
  m: 'menu',
  '+': 'volume_up',
  '=': 'volume_up',
  '-': 'volume_down',
  x: 'mute',
  PageUp: 'channel_up',
  PageDown: 'channel_down',
  ' ': 'play_pause',
  ...Object.fromEntries(Array.from({ length: 10 }, (_v, i) => [String(i), String(i) as AssistKey])),
};

export function keyFromKeyboard(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>): AssistKey | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  return KEYBOARD_KEYS[e.key] ?? KEYBOARD_KEYS[e.key.toLowerCase()] ?? null;
}

/** "m:ss" of a session so far, or its total once it ended. */
export function sessionDuration(s: Pick<AssistSession, 'startedAt' | 'endedAt'>, now = Date.now()): string {
  const end = s.endedAt ? Date.parse(s.endedAt) : now;
  const seconds = Math.max(0, Math.floor((end - Date.parse(s.startedAt)) / 1000));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const sec = String(seconds % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
