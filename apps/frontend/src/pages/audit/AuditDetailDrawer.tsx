import { Box, Chip, Divider, Drawer, IconButton, Stack, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import type { AuditLogEntry } from '@hle/shared';
import { formatDateTime, humanizeAction } from '../../utils/format';

function Field({ label, value }: { label: string; value: string | null }) {
  return (
    <Box>
      <Typography variant="caption" color="text.secondary">{label}</Typography>
      <Typography variant="body2" sx={{ wordBreak: 'break-all' }}>{value || '—'}</Typography>
    </Box>
  );
}

export function AuditDetailDrawer({ entry, onClose }: { entry: AuditLogEntry | null; onClose: () => void }) {
  return (
    <Drawer anchor="right" open={Boolean(entry)} onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 440 } } } }}>
      {entry && (
        <Box sx={{ p: 3 }}>
          <Stack direction="row" sx={{ alignItems: 'center', mb: 2 }}>
            <Typography variant="h6" sx={{ flex: 1 }}>{humanizeAction(entry.action)}</Typography>
            <IconButton onClick={onClose} aria-label="Close details"><CloseIcon /></IconButton>
          </Stack>
          <Chip size="small" color={entry.outcome === 'success' ? 'success' : 'error'} label={entry.outcome} sx={{ mb: 2 }} />
          <Stack spacing={1.5}>
            <Field label="When" value={formatDateTime(entry.occurredAt)} />
            <Field label="Action" value={entry.action} />
            <Field label="Actor" value={entry.actorEmail} />
            <Field label="Actor ID" value={entry.actorId} />
            <Field label="Entity" value={entry.entityType ? `${entry.entityType} ${entry.entityId ?? ''}` : null} />
            <Field label="IP address" value={entry.ipAddress} />
            <Field label="User agent" value={entry.userAgent} />
            <Field label="Request ID" value={entry.requestId} />
          </Stack>
          <Divider sx={{ my: 2 }} />
          <Typography variant="caption" color="text.secondary">Details</Typography>
          <Box component="pre" sx={{ mt: 1, p: 1.5, bgcolor: 'action.hover', borderRadius: 1, fontSize: 12, overflowX: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
            {entry.metadata ? JSON.stringify(entry.metadata, null, 2) : 'No additional details'}
          </Box>
        </Box>
      )}
    </Drawer>
  );
}
