import { describe, expect, it } from 'vitest';
import { addDays, dateRange, daysBetween } from '@hle/shared';
import { change, formatPercent, formatViewing, hourLabel, hoursOf, lastDays, todayIn } from '../src/utils/analytics';

describe('analytics', () => {
  it('writes viewing time in minutes, then hours', () => {
    expect(formatViewing(0)).toBe('0 min');
    expect(formatViewing(35 * 60)).toBe('35 min');
    expect(formatViewing(5400)).toBe('1.5 h');
    expect(formatViewing(1204 * 3600)).toBe('1,204 h');
    expect(hoursOf(5400)).toBe(1.5);
  });

  it('compares with the previous period only when there was one', () => {
    expect(change(150, 100)).toBe(50);
    expect(change(80, 100)).toBe(-20);
    expect(change(10, 0)).toBeNull();
    expect(change(null, 5)).toBeNull();
    expect(formatPercent(null)).toBe('—');
    expect(formatPercent(33.333)).toBe('33.3%');
  });

  it('counts periods in calendar days, today included', () => {
    const { from, to } = lastDays(7, 'UTC');
    expect(to).toBe(todayIn('UTC'));
    expect(daysBetween(from, to)).toBe(7);
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(dateRange('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(hourLabel(7)).toBe('07:00');
  });
});
