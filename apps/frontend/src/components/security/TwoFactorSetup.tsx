import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Alert, Box, Button, Stack, TextField, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { TOTP_CODE_PATTERN, type TwoFactorSetup as Setup } from '@hle/shared';
import { authApi, twoFactorApi } from '../../api/auth';
import { errorMessage } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { securityKeys } from '../../hooks/securityQueries';
import { PasswordField } from '../PasswordField';
import { RecoveryCodesView } from './RecoveryCodesView';

type Step = { kind: 'password' } | { kind: 'scan'; setup: Setup } | { kind: 'codes'; codes: string[] };

const groups = (secret: string) => secret.match(/.{1,4}/g)?.join(' ') ?? secret;

/**
 * Turning on two-step sign-in: confirm the password, scan the QR code (or type the key) into an
 * authenticator app, enter its first code, then save the recovery codes.
 */
export function TwoFactorSetup({ onDone, onCancel }: { onDone: () => void; onCancel?: () => void }) {
  const { user, setUser } = useAuth();
  const qc = useQueryClient();
  const [step, setStep] = useState<Step>({ kind: 'password' });
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const start = () => run(async () => setStep({ kind: 'scan', setup: await twoFactorApi.setup(password) }));
  const confirm = () =>
    run(async () => {
      const { recoveryCodes } = await twoFactorApi.enable(code.replace(/\s/g, ''));
      setUser(await authApi.me());
      await qc.invalidateQueries({ queryKey: securityKeys.twoFactor });
      setStep({ kind: 'codes', codes: recoveryCodes });
    });

  if (step.kind === 'password') {
    return (
      <Stack component="form" spacing={2} onSubmit={(e) => { e.preventDefault(); void start(); }}>
        <Typography variant="body2" color="text.secondary">
          You will need an authenticator app on your phone, such as Google Authenticator, Microsoft Authenticator or 1Password. Enter your password to begin.
        </Typography>
        <PasswordField label="Your password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus fullWidth />
        {error && <Alert severity="error">{error}</Alert>}
        <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
          {onCancel && <Button onClick={onCancel} disabled={busy}>Cancel</Button>}
          <Button type="submit" variant="contained" disabled={!password} loading={busy}>Continue</Button>
        </Stack>
      </Stack>
    );
  }

  if (step.kind === 'scan') {
    return (
      <Stack component="form" spacing={2} onSubmit={(e) => { e.preventDefault(); void confirm(); }}>
        <Typography variant="body2">1. In your authenticator app, add an account and scan this code.</Typography>
        <Box sx={{ alignSelf: 'center', p: 1.5, bgcolor: '#fff', borderRadius: 1, lineHeight: 0 }}>
          <QRCodeSVG value={step.setup.otpauthUrl} size={176} level="M" title="QR code for your authenticator app" />
        </Box>
        <Typography variant="body2" color="text.secondary">
          Can't scan? Enter this key instead: <Box component="code" sx={{ fontFamily: 'monospace', wordBreak: 'break-all' }} aria-label="Setup key">{groups(step.setup.secret)}</Box>
        </Typography>
        <Typography variant="body2">2. Enter the 6-digit code the app shows.</Typography>
        <TextField
          label="6-digit code"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/[^\d\s]/g, '').slice(0, 7))}
          autoComplete="one-time-code"
          slotProps={{ htmlInput: { inputMode: 'numeric' } }}
          autoFocus
          fullWidth
        />
        {error && <Alert severity="error">{error}</Alert>}
        <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
          {onCancel && <Button onClick={onCancel} disabled={busy}>Cancel</Button>}
          <Button type="submit" variant="contained" disabled={!TOTP_CODE_PATTERN.test(code.replace(/\s/g, ''))} loading={busy}>Turn on</Button>
        </Stack>
      </Stack>
    );
  }

  return (
    <Stack spacing={2}>
      <Alert severity="success">Two-step sign-in is on. You will be asked for a code from your app each time you sign in.</Alert>
      <RecoveryCodesView codes={step.codes} account={user?.email ?? ''} />
      <Button variant="contained" onClick={onDone} sx={{ alignSelf: 'flex-end' }}>I have saved the codes</Button>
    </Stack>
  );
}
