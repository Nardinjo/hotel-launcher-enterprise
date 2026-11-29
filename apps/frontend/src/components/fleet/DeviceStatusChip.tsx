import { Chip } from '@mui/material';
import CheckCircleOutlined from '@mui/icons-material/CheckCircleOutlined';
import WarningAmberOutlined from '@mui/icons-material/WarningAmberOutlined';
import PowerSettingsNewOutlined from '@mui/icons-material/PowerSettingsNewOutlined';
import type { DeviceStatus } from '@hle/shared';

const CONFIG: Record<DeviceStatus, { label: string; color: 'success' | 'warning' | 'default'; icon: React.ReactElement }> = {
  online: { label: 'Online', color: 'success', icon: <CheckCircleOutlined /> },
  warning: { label: 'Warning', color: 'warning', icon: <WarningAmberOutlined /> },
  offline: { label: 'Offline', color: 'default', icon: <PowerSettingsNewOutlined /> },
};

export function DeviceStatusChip({ status }: { status: DeviceStatus }) {
  const c = CONFIG[status];
  return <Chip size="small" variant="outlined" color={c.color} icon={c.icon} label={c.label} />;
}
