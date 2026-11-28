import { describe, expect, it } from 'vitest';
import type { ChannelLineup } from '@hle/shared';
import { guideState } from '../src/pages/iptv/guideStatus';

const NOW = Date.parse('2026-11-28T12:00:00Z');
const lineup = (to: string | null, imported = true): ChannelLineup => ({
  id: 'l', name: 'Main', description: '', version: 1, channelCount: 10, enabledCount: 10, hotels: [], updatedBy: null,
  createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
  epg: imported ? { importedAt: '2026-11-27T00:00:00Z', sourceName: 'guide.xml', programmes: 400, channelsWithGuide: 8, from: '2026-11-27T00:00:00Z', to } : null,
});

describe('guideState', () => {
  it('reports no guide, an ended guide, one ending today and days left', () => {
    expect(guideState(lineup(null, false), NOW)).toMatchObject({ label: 'No guide', color: 'default' });
    expect(guideState(lineup('2026-11-28T11:00:00Z'), NOW)).toMatchObject({ label: 'Guide ended', color: 'error' });
    expect(guideState(lineup(null), NOW)).toMatchObject({ label: 'Guide ended' });
    expect(guideState(lineup('2026-11-28T22:00:00Z'), NOW)).toMatchObject({ label: 'Ends today', color: 'warning' });
    expect(guideState(lineup('2026-11-29T13:00:00Z'), NOW)).toMatchObject({ label: '1 day left', color: 'success' });
    const s = guideState(lineup('2026-12-05T12:00:00Z'), NOW);
    expect(s.label).toBe('7 days left');
    expect(s.detail).toContain('8 of 10 channels');
  });
});
