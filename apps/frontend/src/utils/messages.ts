import type { MessageAudience, MessageCounts, MessageStatus } from '@hle/shared';

export const STATUS_LABELS: Record<MessageStatus, string> = { scheduled: 'Scheduled', sent: 'On TVs', expired: 'Expired', withdrawn: 'Withdrawn' };
export const STATUS_COLORS: Record<MessageStatus, 'info' | 'success' | 'default' | 'warning'> = { scheduled: 'info', sent: 'success', expired: 'default', withdrawn: 'warning' };

export const AUDIENCE_LABELS: Record<MessageAudience, string> = {
  all: 'All TVs',
  occupied: 'Occupied rooms',
  floors: 'Floors',
  rooms: 'Rooms',
};
export const AUDIENCE_HELP: Record<MessageAudience, string> = {
  all: 'Every TV of the hotel, including lobby and public screens.',
  occupied: 'TVs in rooms with a checked-in guest. Each message leaves the TV when that guest checks out.',
  floors: 'TVs in the rooms of the floors you choose.',
  rooms: 'TVs in the rooms you choose. A message to a guest leaves the TV when they check out.',
};

export const EXPIRY_CHOICES = [
  { minutes: 60, label: '1 hour' },
  { minutes: 120, label: '2 hours' },
  { minutes: 240, label: '4 hours' },
  { minutes: 720, label: '12 hours' },
  { minutes: 1440, label: '1 day' },
  { minutes: 4320, label: '3 days' },
  { minutes: 10080, label: '1 week' },
] as const;

/** "Read on 2 of 3 TVs", "Delivered to 1 of 3 TVs", "Not sent yet". */
export function deliveryText(status: MessageStatus, c: MessageCounts): string {
  if (status === 'scheduled') return 'Not sent yet';
  if (!c.tvs) return 'No TVs';
  const tvs = `${c.tvs} ${c.tvs === 1 ? 'TV' : 'TVs'}`;
  if (c.read) return `Read on ${c.read} of ${tvs}`;
  return `Delivered to ${c.delivered} of ${tvs}`;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** A Date as the value of a datetime-local input, in the browser's time zone. */
export function toLocalInput(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The ISO time of a datetime-local value; null when it is not a valid time. */
export function fromLocalInput(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const t = new Date(value);
  return Number.isNaN(t.getTime()) ? null : t.toISOString();
}

/** "Sat 29 Nov, 21:30" on the hotel's clock. */
export function hotelTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat(undefined, { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
}
