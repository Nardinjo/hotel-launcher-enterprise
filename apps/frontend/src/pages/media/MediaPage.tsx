import { useSearchParams } from 'react-router-dom';
import { Tab, Tabs } from '@mui/material';
import { PageHeader } from '../../components/PageHeader';
import { LibraryTab } from './LibraryTab';
import { PlaylistsTab } from './PlaylistsTab';
import { SchedulesTab } from './SchedulesTab';

type MediaTab = 'library' | 'playlists' | 'schedules';
const TABS: MediaTab[] = ['library', 'playlists', 'schedules'];

export function MediaPage() {
  const [params, setParams] = useSearchParams();
  const tab: MediaTab = TABS.find((t) => t === params.get('tab')) ?? 'library';
  return (
    <>
      <PageHeader
        title="Media & signage"
        subtitle="Upload images and videos, put them in playlists, and schedule them on TVs as digital signage or as a screensaver."
      />
      <Tabs value={tab} onChange={(_e, v: MediaTab) => setParams(v === 'library' ? {} : { tab: v }, { replace: true })} sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }}>
        <Tab value="library" label="Library" />
        <Tab value="playlists" label="Playlists" />
        <Tab value="schedules" label="Schedules" />
      </Tabs>
      {tab === 'library' && <LibraryTab />}
      {tab === 'playlists' && <PlaylistsTab />}
      {tab === 'schedules' && <SchedulesTab />}
    </>
  );
}
