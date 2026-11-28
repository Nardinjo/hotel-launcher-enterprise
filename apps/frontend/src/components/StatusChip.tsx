import { Chip } from '@mui/material';
import type { UserStatus } from '@hle/shared';

const COLORS: Record<UserStatus, 'success' | 'default' | 'warning'> = { active: 'success', disabled: 'default', locked: 'warning' };
const LABELS: Record<UserStatus, string> = { active: 'Active', disabled: 'Disabled', locked: 'Locked' };

export function StatusChip({ status }: { status: UserStatus }) {
  return <Chip size="small" variant="outlined" color={COLORS[status]} label={LABELS[status]} />;
}
