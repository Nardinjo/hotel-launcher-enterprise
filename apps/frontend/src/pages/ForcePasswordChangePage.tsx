import { Button } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { ChangePasswordForm } from '../components/ChangePasswordForm';
import { useAuth } from '../context/AuthContext';
import { AuthLayout } from '../layouts/AuthLayout';

export function ForcePasswordChangePage() {
  const navigate = useNavigate();
  const { logout } = useAuth();
  return (
    <AuthLayout title="Set a new password" subtitle="An administrator requires you to choose a new password before continuing.">
      <ChangePasswordForm submitLabel="Save and continue" onDone={() => navigate('/', { replace: true })} />
      <Button sx={{ mt: 2 }} size="small" onClick={() => void logout()}>Sign out</Button>
    </AuthLayout>
  );
}
