import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, CardContent, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { useAuth } from '../../context/AuthContext';
import { useApps } from '../../hooks/appQueries';
import { formatRelative } from '../../utils/format';
import { AppFormDialog } from './AppFormDialog';
import { AppIcon, CATEGORY_LABELS, installSummaryText } from './appStatus';
import { UploadApkDialog } from './UploadApkDialog';

export function AppsPage() {
  const { can } = useAuth();
  const apps = useApps();
  const navigate = useNavigate();
  const [uploading, setUploading] = useState(false);
  const [adding, setAdding] = useState(false);
  const list = apps.data ?? [];
  return (
    <>
      <PageHeader
        title="Apps"
        subtitle="Android apps for guests. Upload APKs to install them on TVs, or add apps that are already on the TVs, then choose the hotels that show them on the home screen."
        actions={can('apps.manage') && (
          <>
            <Button startIcon={<AddIcon />} onClick={() => setAdding(true)}>Add preinstalled app</Button>
            <Button variant="contained" startIcon={<UploadFileOutlined />} onClick={() => setUploading(true)}>Upload APK</Button>
          </>
        )}
      />
      <QueryState isLoading={apps.isLoading} error={apps.error} onRetry={() => void apps.refetch()}>
        {list.length === 0 ? (
          <Card>
            <CardContent sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>
              No apps yet. Upload an APK, or add an app that comes with your TVs such as YouTube or Netflix.
            </CardContent>
          </Card>
        ) : (
          <Card>
            <TableContainer>
              <Table>
                <TableHead>
                  <TableRow>
                    <TableCell>App</TableCell>
                    <TableCell>Category</TableCell>
                    <TableCell>Latest version</TableCell>
                    <TableCell>Hotels</TableCell>
                    <TableCell>Installs</TableCell>
                    <TableCell>Last change</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {list.map((a) => {
                    const latest = a.releases[0];
                    return (
                      <TableRow key={a.id} hover sx={{ cursor: 'pointer' }} onClick={() => void navigate(`/apps/${a.id}`)}>
                        <TableCell>
                          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                            <AppIcon url={a.iconUrl} label={a.label} />
                            <div>
                              <Typography variant="body2" sx={{ fontWeight: 600 }}>{a.label}</Typography>
                              <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>{a.packageName}</Typography>
                            </div>
                          </Stack>
                        </TableCell>
                        <TableCell>{CATEGORY_LABELS[a.category]}</TableCell>
                        <TableCell>
                          {latest ? (
                            <>
                              <Typography variant="body2">{latest.versionName || latest.versionCode}</Typography>
                              {a.releases.length > 1 && <Typography variant="caption" color="text.secondary">{a.releases.length} versions</Typography>}
                            </>
                          ) : (
                            <Typography variant="body2" color="text.secondary">Preinstalled</Typography>
                          )}
                        </TableCell>
                        <TableCell>{a.hotels.length ? a.hotels.map((h) => h.hotelName).join(', ') : <Typography variant="body2" color="text.secondary">None</Typography>}</TableCell>
                        <TableCell>
                          <Typography variant="body2" color={a.installs.failed ? 'error' : a.hotels.length ? 'text.primary' : 'text.secondary'}>
                            {installSummaryText(a.installs, a.hotels.length > 0, a.releases.length === 0)}
                          </Typography>
                        </TableCell>
                        <TableCell>
                          <Typography variant="body2">{formatRelative(a.updatedAt)}</Typography>
                          {a.updatedBy && <Typography variant="caption" color="text.secondary">{a.updatedBy}</Typography>}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          </Card>
        )}
      </QueryState>
      <UploadApkDialog open={uploading} onClose={() => setUploading(false)} />
      <AppFormDialog open={adding} app={null} onClose={() => setAdding(false)} />
    </>
  );
}
