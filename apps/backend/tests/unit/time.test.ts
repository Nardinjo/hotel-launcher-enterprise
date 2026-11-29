import { describe, expect, it } from 'vitest';
import { addSeconds, localDate, parseJson, toIso, zonedStartOfDay } from '../../src/utils/time.js';

describe('hotel-local dates', () => {
  it('gives the date on the hotel’s clock, which can differ from UTC', () => {
    const at = new Date('2026-11-29T23:30:00Z');
    expect(localDate('UTC', at)).toBe('2026-11-29');
    expect(localDate('Africa/Tripoli', at)).toBe('2026-11-30');
    expect(localDate('America/New_York', at)).toBe('2026-11-29');
    expect(localDate('Pacific/Kiritimati', new Date('2026-11-29T10:30:00Z'))).toBe('2026-11-30');
  });

  it('finds when a day starts in the hotel’s zone, across daylight saving changes', () => {
    expect(zonedStartOfDay('UTC', '2026-06-01')).toBe('2026-06-01T00:00:00.000Z');
    expect(zonedStartOfDay('Europe/Rome', '2026-01-15')).toBe('2026-01-14T23:00:00.000Z');
    expect(zonedStartOfDay('Europe/Rome', '2026-07-15')).toBe('2026-07-14T22:00:00.000Z');
    // The days the clocks change: Rome springs forward on 29 March and falls back on 25 October 2026.
    expect(zonedStartOfDay('Europe/Rome', '2026-03-29')).toBe('2026-03-28T23:00:00.000Z');
    expect(zonedStartOfDay('Europe/Rome', '2026-10-25')).toBe('2026-10-24T22:00:00.000Z');
    expect(zonedStartOfDay('America/New_York', '2026-03-08')).toBe('2026-03-08T05:00:00.000Z');
    expect(zonedStartOfDay('Asia/Kolkata', '2026-11-29')).toBe('2026-11-28T18:30:00.000Z');
    // Havana changes its clocks at midnight: that day starts at 01:00 local.
    expect(zonedStartOfDay('America/Havana', '2026-03-08')).toBe('2026-03-08T05:00:00.000Z');
    // Santiago moves its clocks at midnight both ways.
    expect(zonedStartOfDay('America/Santiago', '2026-09-06')).toBe('2026-09-06T04:00:00.000Z');
    expect(zonedStartOfDay('America/Santiago', '2026-04-05')).toBe('2026-04-05T04:00:00.000Z');
  });

  it('converts timestamps and stored JSON safely', () => {
    expect(toIso(null)).toBeNull();
    expect(toIso(new Date('2026-11-29T10:00:00Z'))).toBe('2026-11-29T10:00:00.000Z');
    expect(addSeconds(new Date('2026-11-29T10:00:00Z'), 90).toISOString()).toBe('2026-11-29T10:01:30.000Z');
    expect(parseJson<{ a: number }>('{"a":1}')).toEqual({ a: 1 });
    expect(parseJson({ a: 2 })).toEqual({ a: 2 });
    expect(parseJson('not json')).toBeNull();
    expect(parseJson(null)).toBeNull();
  });
});
