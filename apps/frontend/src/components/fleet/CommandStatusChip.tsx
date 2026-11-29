import { Chip } from '@mui/material';
import type { CommandStatus } from '@hle/shared';
import { COMMAND_STATUS_COLOR, COMMAND_STATUS_LABEL } from '../../utils/commands';

export function CommandStatusChip({ status }: { status: CommandStatus }) {
  return <Chip size="small" variant="outlined" color={COMMAND_STATUS_COLOR[status]} label={COMMAND_STATUS_LABEL[status]} />;
}
