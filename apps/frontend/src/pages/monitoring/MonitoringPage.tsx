import { useSearchParams } from 'react-router-dom';
import { Box, Tab, Tabs } from '@mui/material';
import { PageHeader } from '../../components/PageHeader';
import { useFleetRealtime } from '../../hooks/useFleetRealtime';
import { MaintenanceTab } from './MaintenanceTab';
import { NotificationsTab } from './NotificationsTab';
import { OverviewTab } from './OverviewTab';
import { RulesTab } from './RulesTab';

const TABS = [
  { value: 'overview', label: 'Overview' },
  { value: 'rules', label: 'Alert rules' },
  { value: 'notifications', label: 'Notifications' },
  { value: 'maintenance', label: 'Maintenance' },
] as const;
type MonitoringTab = (typeof TABS)[number]['value'];

export function MonitoringPage() {
  useFleetRealtime();
  const [params, setParams] = useSearchParams();
  const tab: MonitoringTab = TABS.some((t) => t.value === params.get('tab')) ? (params.get('tab') as MonitoringTab) : 'overview';
  return (
    <>
      <PageHeader title="Monitoring" subtitle="How the TVs are doing across hotels, what raises an alert, who hears about it, and planned maintenance." />
      <Box sx={{ borderBottom: 1, borderColor: 'divider', mb: 2 }}>
        <Tabs value={tab} onChange={(_e, v: MonitoringTab) => setParams(v === 'overview' ? {} : { tab: v }, { replace: true })} variant="scrollable" allowScrollButtonsMobile>
          {TABS.map((t) => <Tab key={t.value} value={t.value} label={t.label} />)}
        </Tabs>
      </Box>
      {tab === 'overview' && <OverviewTab />}
      {tab === 'rules' && <RulesTab />}
      {tab === 'notifications' && <NotificationsTab />}
      {tab === 'maintenance' && <MaintenanceTab />}
    </>
  );
}
