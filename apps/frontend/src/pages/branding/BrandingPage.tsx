import { useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { Alert, Box, Button, Card, CardActionArea, CardContent, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import { errorMessage } from '../../api/client';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { TvPreview } from '../../components/fleet/TvPreview';
import { useAuth } from '../../context/AuthContext';
import { useThemeMutations, useThemes } from '../../hooks/themeQueries';
import { formatRelative } from '../../utils/format';
import { ThemeStatusChip } from './themeStatus';

function NewThemeDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const themes = useThemes();
  const { create } = useThemeMutations();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [copyFrom, setCopyFrom] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const t = await create.mutateAsync({ name: name.trim(), description: description.trim() || undefined, copyFromId: copyFrom || undefined });
      onClose();
      void navigate(`/branding/${t.id}`);
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <Dialog open={open} onClose={create.isPending ? undefined : onClose} maxWidth="xs" fullWidth>
      <form onSubmit={(e) => void submit(e)} noValidate>
        <DialogTitle>New theme</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} required autoFocus slotProps={{ htmlInput: { maxLength: 120 } }} />
            <TextField label="Description" value={description} onChange={(e) => setDescription(e.target.value)} multiline minRows={2} slotProps={{ htmlInput: { maxLength: 500 } }} />
            <TextField select label="Start from" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
              <MenuItem value="">The built-in look</MenuItem>
              {themes.data?.map((t) => <MenuItem key={t.id} value={t.id}>A copy of {t.name}</MenuItem>)}
            </TextField>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={create.isPending}>Cancel</Button>
          <Button type="submit" variant="contained" disabled={!name.trim()} loading={create.isPending}>Create</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

export function BrandingPage() {
  const { can } = useAuth();
  const themes = useThemes();
  const [creating, setCreating] = useState(false);
  const list = themes.data ?? [];
  return (
    <>
      <PageHeader
        title="Branding"
        subtitle="Themes set the wallpaper, colours, font and layout of the TV home screen. Edit a draft, then publish it to every TV of the hotels that use the theme."
        actions={can('branding.manage') && <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>New theme</Button>}
      />
      <QueryState isLoading={themes.isLoading} error={themes.error} onRetry={() => void themes.refetch()}>
        {list.length === 0 ? (
          <Card>
            <CardContent sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>
              No themes yet. TVs use the built-in look until a hotel is given a published theme.
            </CardContent>
          </Card>
        ) : (
          <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(3, 1fr)' } }}>
            {list.map((t) => (
              <Card key={t.id}>
                <CardActionArea component={RouterLink} to={`/branding/${t.id}`} sx={{ height: '100%', alignItems: 'stretch' }}>
                  <Box sx={{ p: 1.5, pb: 0 }}>
                    <TvPreview settings={t.published ?? t.draft} mediaPath={t.mediaPath} hotel={null} roomNumber={null} />
                  </Box>
                  <CardContent>
                    <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>{t.name}</Typography>
                    {t.description && <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{t.description}</Typography>}
                    <Box sx={{ mb: 1 }}><ThemeStatusChip theme={t} /></Box>
                    <Typography variant="body2" color="text.secondary">
                      {t.hotels.length === 0 ? 'Not used by any hotel' : `Used by ${t.hotels.map((h) => h.name).join(', ')}`}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">Edited {formatRelative(t.updatedAt)}{t.updatedBy ? ` by ${t.updatedBy}` : ''}</Typography>
                  </CardContent>
                </CardActionArea>
              </Card>
            ))}
          </Box>
        )}
      </QueryState>
      <NewThemeDialog open={creating} onClose={() => setCreating(false)} />
    </>
  );
}
