import { Chip, Tooltip } from '@mui/material';
import type { ChannelLineup } from '@hle/shared';
import { formatDateTime } from '../../utils/format';

const DAY = 86_400_000;

/** How much programme guide the lineup has left: none, running out (under a day), or until when. */
export function guideState(lineup: ChannelLineup, now = Date.now()): { label: string; color: 'default' | 'success' | 'warning' | 'error'; detail: string } {
  const epg = lineup.epg;
  if (!epg) return { label: 'No guide', color: 'default', detail: 'Import an XMLTV file to show what is on.' };
  const until = epg.to ? new Date(epg.to).getTime() : 0;
  const detail = `${epg.programmes} programmes for ${epg.channelsWithGuide} of ${lineup.channelCount} channels, from ${epg.sourceName}, imported ${formatDateTime(epg.importedAt)}`;
  if (until <= now) return { label: 'Guide ended', color: 'error', detail: `${detail}. Import a newer file.` };
  const days = Math.floor((until - now) / DAY);
  if (days < 1) return { label: 'Ends today', color: 'warning', detail };
  return { label: `${days} ${days === 1 ? 'day' : 'days'} left`, color: 'success', detail };
}

export function GuideStatusChip({ lineup }: { lineup: ChannelLineup }) {
  const s = guideState(lineup);
  return (
    <Tooltip title={s.detail}>
      <Chip size="small" variant="outlined" color={s.color} label={s.label} />
    </Tooltip>
  );
}
