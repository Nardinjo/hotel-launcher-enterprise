import { useRef, useState } from 'react';
import { Link as RouterLink, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Alert, Box, Button, Link, Stack, Tab, Tabs, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { APP_ICON_MAX_BYTES } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { QueryState } from '../../components/QueryState';
import { useAuth } from '../../context/AuthContext';
import { useApp, useAppMutations } from '../../hooks/appQueries';
import { IMAGE_TYPES } from '../../utils/images';
import { AppFormDialog } from './AppFormDialog';
import { AppIcon, CATEGORY_LABELS, installSummaryText } from './appStatus';
import { HotelsTab } from './HotelsTab';
import { InstallsTab } from './InstallsTab';
import { ReleasesTab } from './ReleasesTab';

const TABS = ['releases', 'hotels', 'installs'] as const;
type AppTab = (typeof TABS)[number];

export function AppPage() {
  const { appId = '' } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { can } = useAuth();
  const query = useApp(appId);
  const m = useAppMutations();
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [iconError, setIconError] = useState<string | null>(null);
  const iconInput = useRef<HTMLInputElement>(null);
  const app = query.data;
  const editable = can('apps.manage');
  const tab: AppTab = TABS.find((t) => t === params.get('tab')) ?? 'releases';

  const onIcon = async (file: File | undefined) => {
    if (iconInput.current) iconInput.current.value = '';
    if (!file || !app) return;
    setIconError(null);
    if (!IMAGE_TYPES.includes(file.type)) return setIconError('Use a PNG, JPEG or WebP image.');
    if (file.size > APP_ICON_MAX_BYTES) return setIconError('The image is larger than 5 MB.');
    try {
      await m.setIcon.mutateAsync({ id: app.id, file });
    } catch (err) {
      setIconError(errorMessage(err));
    }
  };

  return (
    <QueryState isLoading={query.isLoading} error={query.error} onRetry={() => void query.refetch()}>
      {app && (
        <>
          <Link component={RouterLink} to="/apps" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, mb: 1 }}><ArrowBackIcon fontSize="small" /> Apps</Link>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ mb: 2, alignItems: { md: 'flex-end' }, justifyContent: 'space-between' }}>
            <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
              <AppIcon url={app.iconUrl} label={app.label} size={64} />
              <Box>
                <Typography variant="h5" component="h1">{app.label}</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ fontFamily: 'monospace' }}>{app.packageName}</Typography>
                <Typography variant="body2" sx={{ mt: 0.5 }}>
                  {CATEGORY_LABELS[app.category]} · {app.releases[0] ? `Latest ${app.releases[0].versionName || app.releases[0].versionCode}` : 'Preinstalled on TVs'} · {installSummaryText(app.installs, app.hotels.length > 0, app.releases.length === 0)}
                </Typography>
                {app.description && <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>{app.description}</Typography>}
              </Box>
            </Stack>
            {editable && (
              <Stack direction="row" spacing={1}>
                <input ref={iconInput} type="file" accept={IMAGE_TYPES.join(',')} hidden onChange={(e) => void onIcon(e.target.files?.[0])} aria-label="Icon file" />
                <Button onClick={() => iconInput.current?.click()} loading={m.setIcon.isPending}>{app.iconUrl ? 'Replace icon' : 'Upload icon'}</Button>
                <Button onClick={() => setEditing(true)}>Edit details</Button>
                <Button color="error" onClick={() => setConfirmDelete(true)}>Delete</Button>
              </Stack>
            )}
          </Stack>
          {iconError && <Alert severity="error" onClose={() => setIconError(null)} sx={{ mb: 2 }}>{iconError}</Alert>}
          <Tabs value={tab} onChange={(_e, v: AppTab) => setParams({ tab: v }, { replace: true })} sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }}>
            <Tab value="releases" label={`Versions (${app.releases.length})`} />
            <Tab value="hotels" label={`Hotels (${app.hotels.length})`} />
            <Tab value="installs" label="Installs" />
          </Tabs>
          {tab === 'releases' && <ReleasesTab app={app} editable={editable} />}
          {tab === 'hotels' && <HotelsTab app={app} editable={editable} />}
          {tab === 'installs' && <InstallsTab app={app} />}
          <AppFormDialog open={editing} app={app} onClose={() => setEditing(false)} />
          <ConfirmDialog
            open={confirmDelete}
            title={`Delete ${app.label}?`}
            message="The app and its uploaded versions are deleted from the server. Take it off every hotel first. TVs that installed it keep it."
            confirmLabel="Delete"
            destructive
            onConfirm={async () => { await m.remove.mutateAsync(app.id); void navigate('/apps'); }}
            onClose={() => setConfirmDelete(false)}
          />
        </>
      )}
    </QueryState>
  );
}
