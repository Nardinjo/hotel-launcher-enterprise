import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Alert, Button, Stack, TextField, Typography } from '@mui/material';
import type { TwoFactorChallenge } from '@hle/shared';
import { useLocation, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { errorMessage, toApiError } from '../api/client';
import { PasswordField } from '../components/PasswordField';
import { useAuth } from '../context/AuthContext';
import { AuthLayout } from '../layouts/AuthLayout';

const schema = z.object({
  email: z.email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
});
type FormValues = z.infer<typeof schema>;

/** The second step: a code from the authenticator app, or a recovery code. */
function CodeStep({ challenge, onSignedIn, onBack }: { challenge: TwoFactorChallenge; onSignedIn: () => void; onBack: (message?: string) => void }) {
  const { completeTwoFactor } = useAuth();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await completeTwoFactor(challenge.challengeToken, code);
      onSignedIn();
    } catch (err) {
      const apiCode = toApiError(err).code;
      if (apiCode === 'CHALLENGE_EXPIRED' || apiCode === 'INVALID_CHALLENGE') return onBack(errorMessage(err));
      setError(errorMessage(err));
      setCode('');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
      <Stack spacing={2}>
        {error && <Alert severity="error">{error}</Alert>}
        <Typography variant="body2" color="text.secondary">Open your authenticator app and enter the 6-digit code. Lost your phone? Enter one of your recovery codes.</Typography>
        <TextField
          label="Code"
          value={code}
          onChange={(e) => setCode(e.target.value.slice(0, 16))}
          autoComplete="one-time-code"
          autoFocus
          fullWidth
          size="medium"
          slotProps={{ htmlInput: { autoCapitalize: 'off', spellCheck: false } }}
        />
        <Button type="submit" variant="contained" size="large" disabled={code.replace(/[\s-]/g, '').length < 6} loading={busy}>Verify</Button>
        <Button size="small" onClick={() => onBack()} disabled={busy}>Use a different account</Button>
      </Stack>
    </form>
  );
}

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = useState<string | null>(null);
  const [challenge, setChallenge] = useState<TwoFactorChallenge | null>(null);
  const { register, handleSubmit, formState, resetField } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } });

  const signedIn = () => {
    const from = (location.state as { from?: string } | null)?.from;
    navigate(from && from !== '/login' ? from : '/', { replace: true });
  };

  const onSubmit = handleSubmit(async (values) => {
    setError(null);
    try {
      const result = await login(values.email, values.password);
      if ('twoFactorRequired' in result && result.twoFactorRequired) {
        setChallenge(result);
        resetField('password');
        return;
      }
      signedIn();
    } catch (err) {
      setError(errorMessage(err));
    }
  });

  if (challenge) {
    return (
      <AuthLayout title="Two-step sign-in" subtitle="One more step to confirm it is you.">
        <CodeStep challenge={challenge} onSignedIn={signedIn} onBack={(message) => { setChallenge(null); setError(message ?? null); }} />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Sign in" subtitle="Use your platform account to continue.">
      <form onSubmit={onSubmit} noValidate>
        <Stack spacing={2}>
          {error && <Alert severity="error">{error}</Alert>}
          <TextField
            label="Email"
            type="email"
            autoComplete="username"
            autoFocus
            fullWidth
            size="medium"
            {...register('email')}
            error={!!formState.errors.email}
            helperText={formState.errors.email?.message}
          />
          <PasswordField
            label="Password"
            autoComplete="current-password"
            fullWidth
            size="medium"
            {...register('password')}
            error={!!formState.errors.password}
            helperText={formState.errors.password?.message}
          />
          <Button type="submit" variant="contained" size="large" loading={formState.isSubmitting}>
            Sign in
          </Button>
        </Stack>
      </form>
    </AuthLayout>
  );
}
