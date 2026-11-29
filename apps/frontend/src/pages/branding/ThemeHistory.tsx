import { useState } from 'react';
import { Alert, Box, Button, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import type { Theme, ThemeVersion } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { QueryState } from '../../components/QueryState';
import { TvPreview } from '../../components/fleet/TvPreview';
import { useAuth } from '../../context/AuthContext';
import { useThemeMutations, useThemeVersions } from '../../hooks/themeQueries';
import { formatDateTime } from '../../utils/format';

/** Published versions, newest first, each restorable as a new version. */
export function ThemeHistory({ theme }: { theme: Theme }) {
  const { can } = useAuth();
  const versions = useThemeVersions(theme.id);
  const { restore } = useThemeMutations();
  const [restoring, setRestoring] = useState<ThemeVersion | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const list = versions.data ?? [];
  return (
    <QueryState isLoading={versions.isLoading} error={versions.error} onRetry={() => void versions.refetch()}>
      {message && <Alert severity="success" onClose={() => setMessage(null)} sx={{ mb: 2 }}>{message}</Alert>}
      {list.length === 0 ? (
        <Card><CardContent sx={{ color: 'text.secondary' }}>Not published yet. Each publish is kept here so you can go back to it.</CardContent></Card>
      ) : (
        <Stack spacing={1.5}>
          {list.map((v) => (
            <Card key={v.version}>
              <CardContent sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '220px 1fr' }, alignItems: 'center' }}>
                <TvPreview settings={v.settings} mediaPath={theme.mediaPath} hotel={null} roomNumber={null} />
                <Box>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 0.5 }}>
                    <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>Version {v.version}</Typography>
                    {v.version === theme.publishedVersion && <Chip size="small" color="success" variant="outlined" label="Live" />}
                  </Stack>
                  {v.note && <Typography variant="body2">{v.note}</Typography>}
                  <Typography variant="body2" color="text.secondary">
                    {formatDateTime(v.publishedAt)}{v.publishedBy ? ` by ${v.publishedBy}` : ''}{v.restoredFrom ? ` · restored version ${v.restoredFrom}` : ''}
                  </Typography>
                  {can('branding.publish') && v.version !== theme.publishedVersion && (
                    <Button size="small" variant="outlined" sx={{ mt: 1 }} onClick={() => setRestoring(v)}>Restore this version</Button>
                  )}
                </Box>
              </CardContent>
            </Card>
          ))}
        </Stack>
      )}
      {restoring && (
        <ConfirmDialog
          open
          title={`Restore version ${restoring.version}?`}
          message={`It is published again as a new version and TVs switch to it within seconds. The current draft is replaced${theme.hasUnpublishedChanges ? ', including unpublished changes' : ''}.`}
          confirmLabel="Restore"
          onConfirm={async () => {
            try {
              const t = await restore.mutateAsync({ id: theme.id, version: restoring.version, note: '' });
              setMessage(`Version ${restoring.version} is live again as version ${t.publishedVersion}.`);
            } catch (err) {
              throw new Error(errorMessage(err));
            }
          }}
          onClose={() => setRestoring(null)}
        />
      )}
    </QueryState>
  );
}
