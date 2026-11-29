import { Button } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { TwoFactorSetup } from '../components/security/TwoFactorSetup';
import { useAuth } from '../context/AuthContext';
import { AuthLayout } from '../layouts/AuthLayout';

/** Shown after sign-in while System settings require two-step sign-in and this user has not set it up. */
export function ForceTwoFactorSetupPage() {
  const navigate = useNavigate();
  const { logout } = useAuth();
  return (
    <AuthLayout title="Set up two-step sign-in" subtitle="Your organisation requires a code from an authenticator app as well as your password.">
      <TwoFactorSetup onDone={() => navigate('/', { replace: true })} />
      <Button sx={{ mt: 2 }} size="small" onClick={() => void logout()}>Sign out</Button>
    </AuthLayout>
  );
}
