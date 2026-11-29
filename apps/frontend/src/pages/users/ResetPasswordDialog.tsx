import { useEffect, useState } from 'react';
import { Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, FormControlLabel, Stack } from '@mui/material';
import type { User } from '@hle/shared';
import { usePasswordRule } from '../../hooks/adminQueries';
import { errorMessage } from '../../api/client';
import { PasswordField } from '../../components/PasswordField';
import { useUserMutations } from '../../hooks/queries';

export function ResetPasswordDialog({ user, onClose }: { user: User | null; onClose: () => void }) {
  const { resetPassword } = useUserMutations();
  const [password, setPassword] = useState('');
  const [mustChange, setMustChange] = useState(true);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rule = usePasswordRule();
  const policyErrors = rule.errors(password);

  useEffect(() => {
    if (user) {
      setPassword('');
      setMustChange(true);
      setTouched(false);
      setError(null);
    }
  }, [user]);

  const submit = async () => {
    setTouched(true);
    if (!user || policyErrors.length) return;
    try {
      await resetPassword.mutateAsync({ id: user.id, password, mustChangePassword: mustChange });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Dialog open={Boolean(user)} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Reset password</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <DialogContentText>
            Set a new password for {user?.fullName}. All of their sessions will be signed out and any lockout cleared.
          </DialogContentText>
          {error && <Alert severity="error">{error}</Alert>}
          <PasswordField
            label="New password"
            autoComplete="new-password"
            fullWidth
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={touched && policyErrors.length > 0}
            helperText={touched && policyErrors.length ? policyErrors.join('. ') : rule.text}
          />
          <FormControlLabel control={<Checkbox checked={mustChange} onChange={(e) => setMustChange(e.target.checked)} />} label="Require a new password at next sign-in" />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" onClick={submit} loading={resetPassword.isPending}>Reset password</Button>
      </DialogActions>
    </Dialog>
  );
}
