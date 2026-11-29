import { describe, expect, it } from 'vitest';
import type { MaintenanceWindow } from '@hle/shared';
import { alertTypeLabel, formatMinutes } from '../src/utils/alerts';
import { fromDrafts, thresholdError, toDraft } from '../src/pages/monitoring/RuleEditor';
import { toLocalInput, windowState } from '../src/pages/monitoring/MaintenanceTab';

describe('alert text', () => {
  it('names alert types and durations', () => {
    expect(alertTypeLabel('device_offline')).toBe('TV offline');
    expect(alertTypeLabel('hotel_outage')).toBe('Hotel outage');
    expect(alertTypeLabel('device_fan_failure')).toBe('Fan failure');
    expect(formatMinutes(null)).toBe('—');
    expect(formatMinutes(0)).toBe('under a minute');
    expect(formatMinutes(45)).toBe('45 min');
    expect(formatMinutes(190)).toBe('3 h 10 min');
    expect(formatMinutes(120)).toBe('2 h');
    expect(formatMinutes(52 * 60)).toBe('2 d 4 h');
  });
});

describe('rule drafts', () => {
  it('checks thresholds against each rule range', () => {
    expect(thresholdError('device_offline', '10')).toBeNull();
    expect(thresholdError('device_offline', '0')).toBe('Use 1 to 1440');
    expect(thresholdError('device_low_storage', '')).toBe('Enter a number');
    expect(thresholdError('device_high_temperature', 'abc')).toBe('Enter a number');
  });

  it('turns drafts into rules, or null while one is invalid', () => {
    const offline = toDraft({ enabled: true, severity: 'critical', threshold: 5 });
    expect(offline).toEqual({ enabled: true, severity: 'critical', threshold: '5' });
    expect(fromDrafts({ device_offline: offline })).toEqual({ device_offline: { enabled: true, severity: 'critical', threshold: 5 } });
    expect(fromDrafts({ device_offline: { ...offline, threshold: '5000' } })).toBeNull();
    expect(fromDrafts({})).toEqual({});
  });
});

describe('maintenance windows', () => {
  const w = (startsAt: string, endsAt: string, active: boolean): MaintenanceWindow => ({ id: '1', hotelId: 'h', hotelName: 'H', startsAt, endsAt, reason: '', createdBy: null, createdAt: startsAt, active });
  it('tells planned, running and ended windows apart', () => {
    const now = Date.parse('2026-11-28T12:00:00Z');
    expect(windowState(w('2026-11-28T11:00:00Z', '2026-11-28T13:00:00Z', true), now)).toBe('active');
    expect(windowState(w('2026-11-28T14:00:00Z', '2026-11-28T15:00:00Z', false), now)).toBe('upcoming');
    expect(windowState(w('2026-11-28T09:00:00Z', '2026-11-28T10:00:00Z', false), now)).toBe('ended');
  });
  it('formats datetime-local values in local time', () => {
    expect(toLocalInput(new Date(2026, 10, 28, 7, 5))).toBe('2026-11-28T07:05');
  });
});
