import { useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { Box, Button, Card, CardActionArea, CardContent, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import { NewSharedItemDialog } from '../../components/NewSharedItemDialog';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { TvPreview } from '../../components/fleet/TvPreview';
import { useAuth } from '../../context/AuthContext';
import { useThemeMutations, useThemes } from '../../hooks/themeQueries';
import { formatRelative } from '../../utils/format';
import { ThemeStatusChip } from './themeStatus';

export function BrandingPage() {
  const { can } = useAuth();
  const themes = useThemes();
  const { create } = useThemeMutations();
  const navigate = useNavigate();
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
      <NewSharedItemDialog
        open={creating}
        onClose={() => setCreating(false)}
        title="New theme"
        blankLabel="The built-in look"
        copyable={list}
        creating={create.isPending}
        onCreate={async (v) => void navigate(`/branding/${(await create.mutateAsync(v)).id}`)}
      />
    </>
  );
}
