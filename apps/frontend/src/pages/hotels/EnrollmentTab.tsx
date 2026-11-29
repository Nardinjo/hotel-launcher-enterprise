import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CardHeader,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import BlockOutlined from '@mui/icons-material/BlockOutlined';
import ContentCopyOutlined from '@mui/icons-material/ContentCopyOutlined';
import type { EnrollmentToken } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { QueryState } from '../../components/QueryState';
import { useEnrollmentCodes, useEnrollmentMutations } from '../../hooks/fleetQueries';
import { formatDateTime } from '../../utils/format';

function tokenState(t: EnrollmentToken): { label: string; color: 'success' | 'default' | 'warning' } {
  if (t.revokedAt) return { label: 'Revoked', color: 'default' };
  if (new Date(t.expiresAt).getTime() <= Date.now()) return { label: 'Expired', color: 'default' };
  if (t.useCount >= t.maxUses) return { label: 'Used up', color: 'warning' };
  return { label: 'Active', color: 'success' };
}

function CreateDialog({ hotelId, open, onClose, onCreated }: { hotelId: string; open: boolean; onClose: () => void; onCreated: (t: EnrollmentToken) => void }) {
  const { create } = useEnrollmentMutations(hotelId);
  const [label, setLabel] = useState('');
  const [maxUses, setMaxUses] = useState('50');
  const [hours, setHours] = useState('72');
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const uses = Number(maxUses);
    const exp = Number(hours);
    if (!Number.isInteger(uses) || uses < 1 || uses > 10000) { setError('Uses must be a whole number from 1 to 10,000'); return; }
    if (!Number.isInteger(exp) || exp < 1 || exp > 2160) { setError('Validity must be 1 to 2,160 hours (90 days)'); return; }
    setError(null);
    try {
      const t = await create.mutateAsync({ label: label.trim() || undefined, maxUses: uses, expiresInHours: exp });
      setLabel('');
      onCreated(t);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Dialog open={open} onClose={create.isPending ? undefined : onClose} maxWidth="xs" fullWidth>
      <form onSubmit={submit} noValidate>
        <DialogTitle>New enrollment code</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <TextField label="Label" placeholder="Floor 3 install" value={label} onChange={(e) => setLabel(e.target.value)} slotProps={{ htmlInput: { maxLength: 120 } }} autoFocus />
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: '1fr 1fr' }}>
              <TextField label="TVs it can enroll" type="number" value={maxUses} onChange={(e) => setMaxUses(e.target.value)} slotProps={{ htmlInput: { min: 1, max: 10000 } }} />
              <TextField label="Valid for (hours)" type="number" value={hours} onChange={(e) => setHours(e.target.value)} slotProps={{ htmlInput: { min: 1, max: 2160 } }} />
            </Box>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={create.isPending}>Cancel</Button>
          <Button type="submit" variant="contained" loading={create.isPending}>Create code</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

export function EnrollmentTab({ hotelId, canManage }: { hotelId: string; canManage: boolean }) {
  const list = useEnrollmentCodes(hotelId);
  const { revoke } = useEnrollmentMutations(hotelId);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<EnrollmentToken | null>(null);
  const [revoking, setRevoking] = useState<EnrollmentToken | null>(null);
  const [copied, setCopied] = useState(false);

  const copy = async (code: string) => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
  };

  return (
    <Stack spacing={2}>
      <Card>
        <CardHeader
          title="Enrollment codes"
          subheader="On first start the TV launcher asks for the server address and an enrollment code. The code links the TV to this hotel."
          action={canManage && <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>New code</Button>}
        />
        {created?.code && (
          <CardContent sx={{ pt: 0 }}>
            <Alert severity="success" onClose={() => { setCreated(null); setCopied(false); }}>
              <Typography variant="body2" sx={{ mb: 1 }}>Copy this code now. It is shown only once.</Typography>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <Typography data-testid="enrollment-code" sx={{ fontFamily: 'monospace', fontSize: 24, letterSpacing: 2, fontWeight: 600 }}>{created.code}</Typography>
                <Tooltip title={copied ? 'Copied' : 'Copy'}>
                  <IconButton aria-label="Copy code" onClick={() => void copy(created.code!)}><ContentCopyOutlined /></IconButton>
                </Tooltip>
              </Stack>
            </Alert>
          </CardContent>
        )}
        <QueryState isLoading={list.isLoading} error={list.error} onRetry={() => void list.refetch()}>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Label</TableCell>
                  <TableCell>State</TableCell>
                  <TableCell align="right">Used</TableCell>
                  <TableCell>Expires</TableCell>
                  <TableCell>Created</TableCell>
                  {canManage && <TableCell align="right" />}
                </TableRow>
              </TableHead>
              <TableBody>
                {list.data?.map((t) => {
                  const s = tokenState(t);
                  return (
                    <TableRow key={t.id}>
                      <TableCell>{t.label || <Typography component="span" variant="body2" color="text.secondary">Unlabelled</Typography>}</TableCell>
                      <TableCell><Chip size="small" variant="outlined" color={s.color} label={s.label} /></TableCell>
                      <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{t.useCount} / {t.maxUses}</TableCell>
                      <TableCell>{formatDateTime(t.expiresAt)}</TableCell>
                      <TableCell>{formatDateTime(t.createdAt)}</TableCell>
                      {canManage && (
                        <TableCell align="right">
                          {s.label === 'Active' && (
                            <Tooltip title="Revoke"><IconButton size="small" aria-label="Revoke code" onClick={() => setRevoking(t)}><BlockOutlined fontSize="small" /></IconButton></Tooltip>
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
                {list.data?.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6}><Box sx={{ py: 4, textAlign: 'center', color: 'text.secondary' }}>No enrollment codes yet.</Box></TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </QueryState>
      </Card>
      <CreateDialog hotelId={hotelId} open={creating} onClose={() => setCreating(false)} onCreated={(t) => { setCreating(false); setCopied(false); setCreated(t); }} />
      <ConfirmDialog
        open={!!revoking}
        title="Revoke this code?"
        message="TVs already enrolled stay connected. The code can no longer enroll new TVs."
        confirmLabel="Revoke"
        destructive
        onConfirm={() => revoke.mutateAsync(revoking!.id)}
        onClose={() => setRevoking(null)}
      />
    </Stack>
  );
}
