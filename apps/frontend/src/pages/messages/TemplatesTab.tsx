import { useState } from 'react';
import { Box, Button, Card, CardActions, CardContent, Chip, Grid, Stack, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import type { MessageTemplate } from '@hle/shared';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { QueryState } from '../../components/QueryState';
import { useAuth } from '../../context/AuthContext';
import { useMessageMutations, useMessageTemplates } from '../../hooks/messageQueries';
import { formatRelative } from '../../utils/format';
import { languageName } from '../../utils/languages';
import { TemplateDialog } from './TemplateDialog';

export function TemplatesTab({ onUse }: { onUse: (t: MessageTemplate) => void }) {
  const { can } = useAuth();
  const manage = can('messages.send');
  const templates = useMessageTemplates();
  const { removeTemplate } = useMessageMutations();
  const [editing, setEditing] = useState<MessageTemplate | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<MessageTemplate | null>(null);
  const rows = templates.data ?? [];
  const mayChange = (t: MessageTemplate) => manage && (t.kind !== 'emergency' || can('messages.emergency'));

  return (
    <>
      {manage && (
        <Stack direction="row" sx={{ mb: 2, justifyContent: 'flex-end' }}>
          <Button startIcon={<AddIcon />} onClick={() => setCreating(true)}>New template</Button>
        </Stack>
      )}
      <QueryState isLoading={templates.isLoading} error={templates.error} onRetry={() => void templates.refetch()}>
        {rows.length === 0 ? (
          <Card><Box sx={{ py: 8, px: 2, textAlign: 'center', color: 'text.secondary' }}>No templates yet. Save texts you send often, like late checkout or housekeeping notices, with their translations.</Box></Card>
        ) : (
          <Grid container spacing={2}>
            {rows.map((t) => (
              <Grid key={t.id} size={{ xs: 12, md: 6, lg: 4 }}>
                <Card sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
                  <CardContent sx={{ flex: 1 }}>
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 0.5 }}>
                      <Typography variant="h6" noWrap sx={{ flex: 1 }}>{t.name}</Typography>
                      {t.kind === 'emergency' && <Chip size="small" color="error" label="Emergency" />}
                    </Stack>
                    <Typography variant="subtitle2">{t.title}</Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden', whiteSpace: 'pre-wrap' }}>{t.body}</Typography>
                    {Object.keys(t.translations).length > 0 && (
                      <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 1 }}>Also in {Object.keys(t.translations).map(languageName).join(', ')}</Typography>
                    )}
                    <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 1 }}>Updated {formatRelative(t.updatedAt)}{t.updatedBy ? ` by ${t.updatedBy}` : ''}</Typography>
                  </CardContent>
                  <CardActions>
                    {manage && (t.kind !== 'emergency' || can('messages.emergency')) && <Button size="small" variant="contained" onClick={() => onUse(t)}>Use</Button>}
                    {mayChange(t) && <Button size="small" onClick={() => setEditing(t)}>Edit</Button>}
                    {mayChange(t) && <Button size="small" color="error" onClick={() => setDeleting(t)}>Delete</Button>}
                  </CardActions>
                </Card>
              </Grid>
            ))}
          </Grid>
        )}
      </QueryState>
      <TemplateDialog open={creating || !!editing} template={editing} onClose={() => { setCreating(false); setEditing(null); }} />
      <ConfirmDialog
        open={!!deleting}
        title={`Delete ${deleting?.name ?? ''}?`}
        message="Messages already sent from it are not affected."
        confirmLabel="Delete"
        destructive
        onConfirm={() => removeTemplate.mutateAsync(deleting!.id)}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}
