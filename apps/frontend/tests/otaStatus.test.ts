import { describe, expect, it } from 'vitest';
import { nextStage, progressSegments, windowText } from '../src/pages/ota/otaStatus';

describe('OTA status helpers', () => {
  it('describes the install window', () => {
    expect(windowText('02:00', '05:00')).toBe('02:00–05:00 hotel time');
    expect(windowText('00:00', '00:00')).toBe('Any time');
  });

  it('suggests the next rollout stage', () => {
    expect(nextStage(5)).toBe(10);
    expect(nextStage(12)).toBe(25);
    expect(nextStage(100)).toBeNull();
  });

  it('keeps progress segments in a fixed order without empty ones', () => {
    const segments = progressSegments({ targeted: 10, updated: 6, inProgress: 0, failed: 1, waiting: 3, notYetReached: 40 });
    expect(segments.map((s) => [s.key, s.count])).toEqual([['updated', 6], ['failed', 1], ['waiting', 3]]);
  });
});
