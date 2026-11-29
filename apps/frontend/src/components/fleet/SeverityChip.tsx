import { Chip } from '@mui/material';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import WarningAmberOutlined from '@mui/icons-material/WarningAmberOutlined';
import ErrorOutline from '@mui/icons-material/ErrorOutlined';
import type { AlertSeverity } from '@hle/shared';

const CONFIG: Record<AlertSeverity, { label: string; color: 'info' | 'warning' | 'error'; icon: React.ReactElement }> = {
  info: { label: 'Info', color: 'info', icon: <InfoOutlined /> },
  warning: { label: 'Warning', color: 'warning', icon: <WarningAmberOutlined /> },
  critical: { label: 'Critical', color: 'error', icon: <ErrorOutline /> },
};

export function SeverityChip({ severity }: { severity: AlertSeverity }) {
  const c = CONFIG[severity];
  return <Chip size="small" variant="outlined" color={c.color} icon={c.icon} label={c.label} />;
}
