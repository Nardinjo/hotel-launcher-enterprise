import { useState } from 'react';
import { Button, Card, Chip, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tooltip, Typography } from '@mui/material';
import AddOutlined from '@mui/icons-material/AddOutlined';
import type { ApiKey, ApiKeyStatus } from '@hle/shared';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { useApiKeyMutations, useApiKeys } from '../../hooks/adminQueries';
import { formatDateTime, formatRelative } from '../../utils/format';
import { ApiKeyDialog } from './ApiKeyDialog';

const STATUS: Record<ApiKeyStatus, { label: string; color: 'success' | 'default' | 'warning' }> = {
  active: { label: 'Active', color: 'success' },
  expired: { label: 'Expired', color: 'warning' },
  revoked: { label: 'Revoked', color: 'default' },
};

export function ApiKeysPage() {
  const keys = useApiKeys();
  const { revoke } = useApiKeyMutations();
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);

  return (
    <>
      <PageHeader
        title="API keys"
        subtitle="Keys for other systems, such as a property management system or a reporting tool, to use the platform's API."
        actions={<Button variant="contained" startIcon={<AddOutlined />} onClick={() => setCreating(true)}>New API key</Button>}
      />
      <QueryState isLoading={keys.isLoading} error={keys.error} onRetry={() => void keys.refetch()}>
        <Card>
          <TableContainer>
            <Table size="small" aria-label="API keys">
              <TableHead>
                <TableRow>
                  <TableCell>Name</TableCell>
                  <TableCell>Access</TableCell>
                  <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>Last used</TableCell>
                  <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>Expires</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {keys.data?.map((k) => (
                  <TableRow key={k.id} sx={{ opacity: k.status === 'active' ? 1 : 0.7 }}>
                    <TableCell>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>{k.name}</Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>{k.prefix}_…</Typography>
                      <Typography variant="caption" color="text.secondary" component="div">Made by {k.createdBy ?? 'a deleted user'}, {formatDateTime(k.createdAt)}</Typography>
                    </TableCell>
                    <TableCell>
                      <Tooltip title={k.permissions.join(', ')}>
                        <Typography variant="body2">{k.permissions.length} {k.permissions.length === 1 ? 'permission' : 'permissions'}</Typography>
                      </Tooltip>
                      <Typography variant="caption" color="text.secondary">{k.allHotels ? 'All hotels' : k.hotels.map((h) => h.name).join(', ') || 'No hotels'}</Typography>
                    </TableCell>
                    <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>
                      {k.lastUsedAt ? <Tooltip title={`${formatDateTime(k.lastUsedAt)}${k.lastUsedIp ? ` from ${k.lastUsedIp}` : ''}`}><span>{formatRelative(k.lastUsedAt)}</span></Tooltip> : 'Never'}
                    </TableCell>
                    <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>{k.revokedAt ? `Revoked ${formatDateTime(k.revokedAt)}` : k.expiresAt ? formatDateTime(k.expiresAt) : 'Never'}</TableCell>
                    <TableCell><Chip size="small" variant="outlined" color={STATUS[k.status].color} label={STATUS[k.status].label} /></TableCell>
                    <TableCell align="right">
                      {k.status !== 'revoked' && <Button size="small" color="error" onClick={() => setRevoking(k)}>Revoke</Button>}
                    </TableCell>
                  </TableRow>
                ))}
                {keys.data?.length === 0 && (
                  <TableRow><TableCell colSpan={6} sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>No API keys yet. Make one for each system that connects, so each can be revoked on its own.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </Card>
        <Stack sx={{ mt: 2 }}>
          <Typography variant="body2" color="text.secondary">Requests made with a key appear in the audit log under the user who made it, with the key's name.</Typography>
        </Stack>
      </QueryState>
      <ApiKeyDialog open={creating} onClose={() => setCreating(false)} />
      <ConfirmDialog
        open={!!revoking}
        title={`Revoke ${revoking?.name ?? 'key'}?`}
        message="The system using this key loses access at once. This cannot be undone; make a new key to connect it again."
        confirmLabel="Revoke key"
        destructive
        onConfirm={() => revoke.mutateAsync(revoking!.id)}
        onClose={() => setRevoking(null)}
      />
    </>
  );
}
