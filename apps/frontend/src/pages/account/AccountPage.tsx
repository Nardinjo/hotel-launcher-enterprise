import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CardHeader,
  Chip,
  IconButton,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import ComputerOutlined from '@mui/icons-material/ComputerOutlined';
import LogoutOutlined from '@mui/icons-material/LogoutOutlined';
import { useQueryClient } from '@tanstack/react-query';
import { authApi } from '../../api/auth';
import { errorMessage } from '../../api/client';
import { ChangePasswordForm } from '../../components/ChangePasswordForm';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { useAuth } from '../../context/AuthContext';
import { queryKeys, useSessions } from '../../hooks/queries';
import { sessionStore } from '../../services/session';
import { TwoFactorCard } from './TwoFactorCard';
import { describeUserAgent, formatDateTime, formatRelative } from '../../utils/format';

export function AccountPage() {
  const { user } = useAuth();
  const sessions = useSessions();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);

  const revoke = async (id: string) => {
    setError(null);
    try {
      await authApi.revokeSession(id);
      await queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <>
      <PageHeader title="My account" subtitle="Your profile, password, two-step sign-in and active sessions." />
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' }, alignItems: 'start' }}>
        <Stack spacing={2}>
          <Card>
            <CardHeader title="Profile" />
            <CardContent sx={{ pt: 0 }}>
              <Stack spacing={1.5}>
                <Box>
                  <Typography variant="caption" color="text.secondary">Name</Typography>
                  <Typography>{user?.fullName}</Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary">Email</Typography>
                  <Typography>{user?.email}</Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary">Roles</Typography>
                  <Stack direction="row" spacing={0.5} sx={{ mt: 0.5, flexWrap: 'wrap', gap: 0.5 }}>
                    {user?.roles.map((r) => <Chip key={r.id} size="small" label={r.name} />)}
                  </Stack>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary">Permissions</Typography>
                  <Typography variant="body2">{user?.permissions.length} granted</Typography>
                </Box>
              </Stack>
            </CardContent>
          </Card>
          <TwoFactorCard />
          <Card>
            <CardHeader title="Change password" subheader="Changing your password signs out your other sessions." />
            <CardContent sx={{ pt: 0 }}>
              <ChangePasswordForm onDone={() => void queryClient.invalidateQueries({ queryKey: queryKeys.sessions })} />
            </CardContent>
          </Card>
        </Stack>
        <Card>
          <CardHeader
            title="Active sessions"
            subheader="Devices currently signed in to your account."
            action={<Button color="error" size="small" onClick={() => setConfirmAll(true)}>Sign out everywhere</Button>}
          />
          <CardContent sx={{ pt: 0 }}>
            {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
            <QueryState isLoading={sessions.isLoading} error={sessions.error} onRetry={() => void sessions.refetch()}>
              <List disablePadding>
                {sessions.data?.map((s) => (
                  <ListItem
                    key={s.id}
                    divider
                    secondaryAction={
                      !s.current && (
                        <Tooltip title="Sign out this session">
                          <IconButton edge="end" aria-label="Sign out session" onClick={() => void revoke(s.id)}>
                            <LogoutOutlined fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      )
                    }
                  >
                    <ListItemIcon><ComputerOutlined /></ListItemIcon>
                    <ListItemText
                      primary={
                        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                          <span>{describeUserAgent(s.userAgent)}</span>
                          {s.current && <Chip size="small" color="primary" label="This device" />}
                        </Stack>
                      }
                      secondary={`${s.ipAddress ?? 'Unknown IP'} · signed in ${formatDateTime(s.createdAt)} · active ${formatRelative(s.lastUsedAt)}`}
                    />
                  </ListItem>
                ))}
              </List>
            </QueryState>
          </CardContent>
        </Card>
      </Box>
      <ConfirmDialog
        open={confirmAll}
        title="Sign out everywhere"
        message="This ends every session of your account, including this one."
        confirmLabel="Sign out everywhere"
        destructive
        onConfirm={async () => {
          await authApi.logoutAll();
          sessionStore.set(null);
          navigate('/login', { replace: true });
        }}
        onClose={() => setConfirmAll(false)}
      />
    </>
  );
}
