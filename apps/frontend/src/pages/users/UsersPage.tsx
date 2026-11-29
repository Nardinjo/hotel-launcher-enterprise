import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  Chip,
  IconButton,
  InputAdornment,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Tooltip,
  Snackbar,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import SearchIcon from '@mui/icons-material/Search';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import EditOutlined from '@mui/icons-material/EditOutlined';
import KeyOutlined from '@mui/icons-material/KeyOutlined';
import LockOpenOutlined from '@mui/icons-material/LockOpenOutlined';
import BlockOutlined from '@mui/icons-material/BlockOutlined';
import CheckCircleOutline from '@mui/icons-material/CheckCircleOutlined';
import LogoutOutlined from '@mui/icons-material/LogoutOutlined';
import DeleteOutline from '@mui/icons-material/DeleteOutlined';
import type { User } from '@hle/shared';
import type { UserListParams } from '../../api/users';
import { errorMessage } from '../../api/client';
import PhonelinkLockOutlined from '@mui/icons-material/PhonelinkLockOutlined';
import PhonelinkEraseOutlined from '@mui/icons-material/PhonelinkEraseOutlined';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { Can } from '../../components/RequirePermission';
import { SortableHeader } from '../../components/SortableHeader';
import { StatusChip } from '../../components/StatusChip';
import { useAuth } from '../../context/AuthContext';
import { useDebounce } from '../../hooks/useDebounce';
import { useRoles, useUserList, useUserMutations } from '../../hooks/queries';
import { formatRelative } from '../../utils/format';
import { ResetPasswordDialog } from './ResetPasswordDialog';
import { UserFormDialog } from './UserFormDialog';

type Confirm = { title: string; message: string; label: string; destructive?: boolean; action: () => Promise<unknown> } | null;

export function UsersPage() {
  const { user: me, can } = useAuth();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<UserListParams['status'] | ''>('');
  const [roleId, setRoleId] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const [sort, setSort] = useState<UserListParams['sort']>('fullName');
  const [order, setOrder] = useState<'asc' | 'desc'>('asc');
  const debouncedSearch = useDebounce(search);

  const params: UserListParams = {
    page: page + 1,
    pageSize,
    sort,
    order,
    ...(debouncedSearch ? { search: debouncedSearch } : {}),
    ...(status ? { status } : {}),
    ...(roleId ? { roleId } : {}),
  };
  const list = useUserList(params);
  const roles = useRoles();
  const mutations = useUserMutations();

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [resetting, setResetting] = useState<User | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [menu, setMenu] = useState<{ anchor: HTMLElement; user: User } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>, success: string) => {
    setActionError(null);
    try {
      await fn();
      setToast(success);
    } catch (err) {
      setActionError(errorMessage(err));
    }
  };

  const openMenu = (anchor: HTMLElement, user: User) => setMenu({ anchor, user });
  const closeMenu = () => setMenu(null);
  const target = menu?.user;

  return (
    <>
      <PageHeader
        title="Users"
        subtitle="Platform accounts, their roles and their access status."
        actions={
          <Can permissions={['users.create']}>
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => { setEditing(null); setFormOpen(true); }}>
              New user
            </Button>
          </Can>
        }
      />

      <Card>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ p: 2 }}>
          <TextField
            placeholder="Search by name or email"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(0); }}
            sx={{ flex: 1 }}
            slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }, htmlInput: { 'aria-label': 'Search users' } }}
          />
          <TextField select label="Status" value={status} onChange={(e) => { setStatus(e.target.value as typeof status); setPage(0); }} sx={{ minWidth: 160 }}>
            <MenuItem value="">All statuses</MenuItem>
            <MenuItem value="active">Active</MenuItem>
            <MenuItem value="locked">Locked</MenuItem>
            <MenuItem value="disabled">Disabled</MenuItem>
          </TextField>
          {can('roles.read') && (
            <TextField select label="Role" value={roleId} onChange={(e) => { setRoleId(e.target.value); setPage(0); }} sx={{ minWidth: 200 }}>
              <MenuItem value="">All roles</MenuItem>
              {(roles.data ?? []).map((r) => <MenuItem key={r.id} value={r.id}>{r.name}</MenuItem>)}
            </TextField>
          )}
        </Stack>
        {actionError && <Alert severity="error" sx={{ mx: 2, mb: 2 }} onClose={() => setActionError(null)}>{actionError}</Alert>}
        <QueryState isLoading={list.isLoading} error={list.error} onRetry={() => void list.refetch()}>
          <TableContainer>
            <Table size="medium">
              <TableHead>
                <TableRow>
                  <SortableHeader label="Name" column="fullName" sort={sort} order={order} onSort={(c, o) => { setSort(c); setOrder(o); }} />
                  <SortableHeader label="Email" column="email" sort={sort} order={order} onSort={(c, o) => { setSort(c); setOrder(o); }} />
                  <TableCell>Roles</TableCell>
                  <SortableHeader label="Status" column="status" sort={sort} order={order} onSort={(c, o) => { setSort(c); setOrder(o); }} />
                  <SortableHeader label="Last sign-in" column="lastLoginAt" sort={sort} order={order} onSort={(c, o) => { setSort(c); setOrder(o); }} />
                  <TableCell align="right" />
                </TableRow>
              </TableHead>
              <TableBody>
                {list.data?.data.map((u) => (
                  <TableRow key={u.id} hover>
                    <TableCell>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>{u.fullName}</Typography>
                      {u.id === me?.id && <Typography variant="caption" color="text.secondary">You</Typography>}
                    </TableCell>
                    <TableCell>{u.email}</TableCell>
                    <TableCell>
                      <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', gap: 0.5 }}>
                        {u.roles.length ? u.roles.map((r) => <Chip key={r.id} size="small" label={r.name} />) : <Typography variant="caption" color="text.secondary">No roles</Typography>}
                      </Stack>
                    </TableCell>
                    <TableCell>
                      <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', gap: 0.5 }}>
                        <StatusChip status={u.status} />
                        {u.twoFactorEnabled && (
                          <Tooltip title="Signs in with an authenticator code">
                            <Chip size="small" variant="outlined" icon={<PhonelinkLockOutlined />} label="2-step" />
                          </Tooltip>
                        )}
                      </Stack>
                    </TableCell>
                    <TableCell>{formatRelative(u.lastLoginAt)}</TableCell>
                    <TableCell align="right">
                      {(can('users.update') || can('users.delete')) && (
                        <IconButton size="small" aria-label={`Actions for ${u.fullName}`} onClick={(e) => openMenu(e.currentTarget, u)}>
                          <MoreVertIcon fontSize="small" />
                        </IconButton>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
                {list.data && list.data.data.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6}>
                      <Box sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>No users match these filters.</Box>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <TablePagination
            component="div"
            count={list.data?.meta.total ?? 0}
            page={page}
            rowsPerPage={pageSize}
            rowsPerPageOptions={[10, 25, 50, 100]}
            onPageChange={(_e, p) => setPage(p)}
            onRowsPerPageChange={(e) => { setPageSize(Number(e.target.value)); setPage(0); }}
          />
        </QueryState>
      </Card>

      <Menu anchorEl={menu?.anchor} open={Boolean(menu)} onClose={closeMenu}>
        {target && can('users.update') && (
          <MenuItem onClick={() => { setEditing(target); setFormOpen(true); closeMenu(); }}>
            <ListItemIcon><EditOutlined fontSize="small" /></ListItemIcon><ListItemText>Edit</ListItemText>
          </MenuItem>
        )}
        {target && can('users.update') && (
          <MenuItem onClick={() => { setResetting(target); closeMenu(); }}>
            <ListItemIcon><KeyOutlined fontSize="small" /></ListItemIcon><ListItemText>Reset password</ListItemText>
          </MenuItem>
        )}
        {target?.status === 'locked' && can('users.update') && (
          <MenuItem onClick={() => { closeMenu(); void run(() => mutations.unlock.mutateAsync(target.id), `${target.fullName} unlocked`); }}>
            <ListItemIcon><LockOpenOutlined fontSize="small" /></ListItemIcon><ListItemText>Unlock</ListItemText>
          </MenuItem>
        )}
        {target?.twoFactorEnabled && target.id !== me?.id && can('users.update') && (
          <MenuItem
            onClick={() => {
              closeMenu();
              setConfirm({
                title: 'Reset two-step sign-in',
                message: `For a lost phone: ${target.fullName} is signed out everywhere and signs in next time with the password only (or sets up a new authenticator, if it is required). Check it is really them asking first.`,
                label: 'Reset',
                destructive: true,
                action: () => mutations.resetTwoFactor.mutateAsync(target.id),
              });
            }}
          >
            <ListItemIcon><PhonelinkEraseOutlined fontSize="small" /></ListItemIcon><ListItemText>Reset two-step sign-in</ListItemText>
          </MenuItem>
        )}
        {target && target.id !== me?.id && can('users.update') && (
          <MenuItem
            onClick={() => {
              closeMenu();
              const disabling = target.status !== 'disabled';
              setConfirm({
                title: disabling ? 'Disable user' : 'Enable user',
                message: disabling ? `${target.fullName} will be signed out everywhere and unable to sign in.` : `${target.fullName} will be able to sign in again.`,
                label: disabling ? 'Disable' : 'Enable',
                destructive: disabling,
                action: () => mutations.update.mutateAsync({ id: target.id, body: { status: disabling ? 'disabled' : 'active' } }),
              });
            }}
          >
            <ListItemIcon>{target.status === 'disabled' ? <CheckCircleOutline fontSize="small" /> : <BlockOutlined fontSize="small" />}</ListItemIcon>
            <ListItemText>{target.status === 'disabled' ? 'Enable' : 'Disable'}</ListItemText>
          </MenuItem>
        )}
        {target && can('users.update') && (
          <MenuItem
            onClick={() => {
              closeMenu();
              setConfirm({
                title: 'Sign out everywhere',
                message: `End every active session of ${target.fullName}?`,
                label: 'Sign out',
                action: () => mutations.revokeSessions.mutateAsync(target.id),
              });
            }}
          >
            <ListItemIcon><LogoutOutlined fontSize="small" /></ListItemIcon><ListItemText>Sign out everywhere</ListItemText>
          </MenuItem>
        )}
        {target && target.id !== me?.id && can('users.delete') && (
          <MenuItem
            sx={{ color: 'error.main' }}
            onClick={() => {
              closeMenu();
              setConfirm({
                title: 'Delete user',
                message: `Permanently delete ${target.fullName} (${target.email})? Their audit history is kept.`,
                label: 'Delete',
                destructive: true,
                action: () => mutations.remove.mutateAsync(target.id),
              });
            }}
          >
            <ListItemIcon><DeleteOutline fontSize="small" color="error" /></ListItemIcon><ListItemText>Delete</ListItemText>
          </MenuItem>
        )}
      </Menu>

      <UserFormDialog open={formOpen} user={editing} roles={roles.data ?? []} isSelf={editing?.id === me?.id} onClose={() => setFormOpen(false)} />
      <ResetPasswordDialog user={resetting} onClose={() => setResetting(null)} />
      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.title ?? ''}
        message={confirm?.message ?? ''}
        confirmLabel={confirm?.label}
        destructive={confirm?.destructive}
        onConfirm={async () => {
          await confirm?.action();
          setToast('Done');
        }}
        onClose={() => setConfirm(null)}
      />
      <Snackbar open={Boolean(toast)} autoHideDuration={3000} onClose={() => setToast(null)} message={toast} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} />
    </>
  );
}
