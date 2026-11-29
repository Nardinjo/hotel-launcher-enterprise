import { describe, expect, it } from 'vitest';
import { MEDIA_IMAGE_MAX_BYTES, type MediaAsset, type MediaSchedule, type PlaylistItemDetail } from '@hle/shared';
import { daysText, fileProblem, formatSeconds, move, scheduleState, totalSeconds, windowText } from '../src/utils/media';

const schedule = (over: Partial<MediaSchedule> = {}): MediaSchedule => ({
  id: 's1', name: 'Lobby', hotelId: 'h1', hotelName: 'Harbour', hotelTimezone: 'UTC', playlistId: 'p1', playlistName: 'Welcome',
  placement: 'signage', tags: [], startDate: null, endDate: null, daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTime: '08:00', endTime: '22:00',
  idleMinutes: 5, priority: 0, enabled: true, deviceCount: 3, updatedBy: null, updatedAt: '2026-11-28T00:00:00.000Z', ...over,
});

const asset = (over: Partial<MediaAsset>): MediaAsset => ({
  id: 'a', name: 'a', kind: 'image', mimeType: 'image/jpeg', width: 1920, height: 1080, durationSeconds: null, sizeBytes: 1, sha256: 'x',
  url: '/media/a.jpg', thumbnailUrl: null, playlistCount: 0, uploadedBy: null, createdAt: '2026-11-28T00:00:00.000Z', ...over,
});
const item = (a: MediaAsset, durationSeconds = 10): PlaylistItemDetail => ({ assetId: a.id, durationSeconds, asset: a });

// Saturday 28 November 2026, 12:00 UTC.
const noon = new Date('2026-11-28T12:00:00Z');

describe('media helpers', () => {
  it('checks files before upload', () => {
    expect(fileProblem({ name: 'a.png', type: 'image/png', size: 10 })).toBeNull();
    expect(fileProblem({ name: 'a.mp4', type: 'video/mp4', size: 10 })).toBeNull();
    expect(fileProblem({ name: 'a.gif', type: 'image/gif', size: 10 })).toMatch(/use PNG, JPEG or WebP/);
    expect(fileProblem({ name: 'big.jpg', type: 'image/jpeg', size: MEDIA_IMAGE_MAX_BYTES + 1 })).toMatch(/larger than/);
  });

  it('formats lengths, days and windows', () => {
    expect(formatSeconds(null)).toBe('—');
    expect(formatSeconds(45)).toBe('45 s');
    expect(formatSeconds(120)).toBe('2 min');
    expect(formatSeconds(75)).toBe('1 min 15 s');
    expect(daysText([0, 1, 2, 3, 4, 5, 6])).toBe('Every day');
    expect(daysText([1, 2, 3, 4, 5])).toBe('Mon–Fri');
    expect(daysText([6, 0])).toBe('Weekends');
    expect(daysText([0, 3, 1])).toBe('Mon, Wed, Sun');
    expect(windowText(schedule({ startTime: '00:00', endTime: '00:00' }))).toBe('Every day, all day');
    expect(windowText(schedule({ daysOfWeek: [5, 6], startTime: '22:00', endTime: '02:00', startDate: '2026-12-01', endDate: '2026-12-24' })))
      .toBe('Fri, Sat, 22:00–02:00 (overnight), 2026-12-01 to 2026-12-24');
  });

  it('totals a loop and reorders items', () => {
    const img = asset({ id: 'i' });
    const vid = asset({ id: 'v', kind: 'video', durationSeconds: 12.4 });
    expect(totalSeconds([item(img, 8), item(vid)])).toBe(20);
    expect(totalSeconds([item(img), item(asset({ id: 'u', kind: 'video', durationSeconds: null }))])).toBeNull();
    expect(move([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    expect(move([1, 2, 3], 2, 3)).toEqual([1, 2, 3]);
  });

  it('tells where a schedule stands on the hotel clock', () => {
    expect(scheduleState(schedule(), [], noon).state).toBe('on');
    expect(scheduleState(schedule({ enabled: false }), [], noon).state).toBe('disabled');
    expect(scheduleState(schedule({ startTime: '20:00', endTime: '23:00' }), [], noon).state).toBe('waiting');
    expect(scheduleState(schedule({ startDate: '2026-12-01' }), [], noon).state).toBe('upcoming');
    expect(scheduleState(schedule({ endDate: '2026-11-27' }), [], noon).state).toBe('ended');
    // 12:00 UTC is 21:00 in Tokyo, outside 08:00–20:00 there.
    expect(scheduleState(schedule({ hotelTimezone: 'Asia/Tokyo', endTime: '20:00' }), [], noon).state).toBe('waiting');
  });

  it('marks a schedule overridden only by one that reaches the same TVs', () => {
    const low = schedule({ id: 'low', tags: ['lobby'] });
    const high = schedule({ id: 'high', name: 'Gala', priority: 5, tags: ['lobby', 'bar'] });
    const spa = schedule({ id: 'spa', priority: 9, tags: ['spa'] });
    const saver = schedule({ id: 'saver', placement: 'screensaver', priority: 50 });
    const r = scheduleState(low, [low, high, spa, saver], noon);
    expect(r.state).toBe('overridden');
    expect(r.by?.name).toBe('Gala');
    expect(scheduleState(high, [low, high, spa, saver], noon).state).toBe('on');
    expect(scheduleState(low, [low, spa, saver], noon).state).toBe('on');
  });
});
