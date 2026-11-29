import { Chip } from '@mui/material';
import type { AssistSession } from '@hle/shared';
import { sessionStatusLabel } from '../../utils/assist';

export function AssistStatusChip({ session }: { session: Pick<AssistSession, 'status' | 'endReason'> }) {
  const color = session.status === 'active' ? 'success' : session.status === 'waiting_consent' ? 'warning' : 'default';
  return <Chip size="small" variant={session.status === 'ended' ? 'outlined' : 'filled'} color={color} label={sessionStatusLabel(session)} />;
}
