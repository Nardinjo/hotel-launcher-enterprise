import { useState } from 'react';
import { Alert, Button, Card, CardContent, CardHeader, Chip, Dialog, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { authApi, twoFactorApi } from '../../api/auth';
import { QueryState } from '../../components/QueryState';
import { PasswordPromptDialog } from '../../components/security/PasswordPromptDialog';
import { RecoveryCodesView } from '../../components/security/RecoveryCodesView';
import { TwoFactorSetup } from '../../components/security/TwoFactorSetup';
import { useAuth } from '../../context/AuthContext';
import { securityKeys, useTwoFactorStatus } from '../../hooks/securityQueries';
import { formatDateTime } from '../../utils/format';

/** Two-step sign-in on My account: turn it on, get new recovery codes, turn it off. */
export function TwoFactorCard() {
  const { user, setUser } = useAuth();
  const status = useTwoFactorStatus();
  const qc = useQueryClient();
  const [setup, setSetup] = useState(false);
  const [prompt, setPrompt] = useState<'codes' | 'disable' | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const s = status.data;
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: securityKeys.twoFactor });
    setUser(await authApi.me());
  };

  return (
    <Card>
      <CardHeader
        title="Two-step sign-in"
        subheader="A code from an app on your phone as well as your password"
        action={s && <Chip size="small" variant="outlined" color={s.enabled ? 'success' : 'default'} label={s.enabled ? 'On' : 'Off'} sx={{ mt: 1 }} />}
      />
      <CardContent sx={{ pt: 0 }}>
        <QueryState isLoading={status.isLoading} error={status.error} onRetry={() => void status.refetch()}>
          {s && (
            <Stack spacing={2}>
              {s.enabled ? (
                <>
                  <Typography variant="body2">On since {formatDateTime(s.enabledAt)}. {s.recoveryCodesLeft} of 10 recovery codes left.</Typography>
                  {s.recoveryCodesLeft <= 3 && <Alert severity="warning">You are running out of recovery codes. Make new ones and keep them safe.</Alert>}
                  <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
                    <Button variant="outlined" onClick={() => setPrompt('codes')}>New recovery codes</Button>
                    <Button color="error" onClick={() => setPrompt('disable')} disabled={s.required}>Turn off</Button>
                  </Stack>
                  {s.required && <Typography variant="caption" color="text.secondary">Required for everyone on this platform, so it cannot be turned off.</Typography>}
                </>
              ) : (
                <>
                  <Typography variant="body2" color="text.secondary">Without it, anyone who learns your password can sign in as you.</Typography>
                  <Button variant="contained" onClick={() => setSetup(true)} sx={{ alignSelf: 'flex-start' }}>Set up</Button>
                </>
              )}
            </Stack>
          )}
        </QueryState>
      </CardContent>

      <Dialog open={setup} maxWidth="sm" fullWidth onClose={() => undefined}>
        <DialogTitle>Set up two-step sign-in</DialogTitle>
        <DialogContent>
          <TwoFactorSetup onCancel={() => setSetup(false)} onDone={() => { setSetup(false); void refresh(); }} />
        </DialogContent>
      </Dialog>

      <PasswordPromptDialog
        open={prompt === 'codes'}
        title="New recovery codes"
        message="Your old recovery codes stop working and you get ten new ones."
        confirmLabel="Make new codes"
        onConfirm={async (password) => {
          setCodes((await twoFactorApi.recoveryCodes(password)).recoveryCodes);
          setPrompt(null);
          await refresh();
        }}
        onClose={() => setPrompt(null)}
      />
      <PasswordPromptDialog
        open={prompt === 'disable'}
        title="Turn off two-step sign-in?"
        message="Your password alone will be enough to sign in. Your recovery codes stop working."
        confirmLabel="Turn off"
        destructive
        onConfirm={async (password) => {
          await twoFactorApi.disable(password);
          setPrompt(null);
          await refresh();
        }}
        onClose={() => setPrompt(null)}
      />
      <Dialog open={!!codes} maxWidth="sm" fullWidth onClose={() => setCodes(null)}>
        <DialogTitle>Your new recovery codes</DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            {codes && <RecoveryCodesView codes={codes} account={user?.email ?? ''} />}
            <Button variant="contained" onClick={() => setCodes(null)} sx={{ alignSelf: 'flex-end' }}>I have saved the codes</Button>
          </Stack>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
