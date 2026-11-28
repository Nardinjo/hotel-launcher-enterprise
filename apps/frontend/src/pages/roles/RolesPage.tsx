import { useState } from 'react';
import { Box, Button, Card, CardActionArea, CardContent, Chip, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutline from '@mui/icons-material/DeleteOutlined';
import LockOutlined from '@mui/icons-material/LockOutlined';
import type { Role } from '@hle/shared';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { Can } from '../../components/RequirePermission';
import { useAuth } from '../../context/AuthContext';
import { usePermissionCatalog, useRoleMutations, useRoles } from '../../hooks/queries';
import { RoleEditorDialog } from './RoleEditorDialog';

export function RolesPage() {
  const { can } = useAuth();
  const roles = useRoles();
  const catalog = usePermissionCatalog();
  const { remove } = useRoleMutations();
  const [editorOpen, setEditorOpen] = useState(false);
  const [selected, setSelected] = useState<Role | null>(null);
  const [deleting, setDeleting] = useState<Role | null>(null);
  const total = catalog.data?.length ?? 0;

  return (
    <>
      <PageHeader
        title="Roles & permissions"
        subtitle="Roles bundle permissions. Users receive the combined permissions of all roles assigned to them."
        actions={
          <Can permissions={['roles.create']}>
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => { setSelected(null); setEditorOpen(true); }}>New role</Button>
          </Can>
        }
      />
      <QueryState isLoading={roles.isLoading || catalog.isLoading} error={roles.error ?? catalog.error} onRetry={() => void roles.refetch()}>
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: '1fr 1fr 1fr' } }}>
          {roles.data?.map((role) => (
            <Card key={role.id} sx={{ display: 'flex', flexDirection: 'column' }}>
              <CardActionArea onClick={() => { setSelected(role); setEditorOpen(true); }} sx={{ flex: 1, alignItems: 'stretch' }}>
                <CardContent>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1 }}>
                    <Typography variant="h6" sx={{ flex: 1 }}>{role.name}</Typography>
                    {role.isSystem && (
                      <Tooltip title="Built-in role">
                        <LockOutlined fontSize="small" color="disabled" />
                      </Tooltip>
                    )}
                  </Stack>
                  <Typography variant="body2" color="text.secondary" sx={{ minHeight: 40 }}>{role.description || 'No description'}</Typography>
                  <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
                    <Chip size="small" label={`${role.permissions.length} of ${total} permissions`} />
                    <Chip size="small" variant="outlined" label={`${role.userCount} ${role.userCount === 1 ? 'user' : 'users'}`} />
                  </Stack>
                </CardContent>
              </CardActionArea>
              {!role.isSystem && can('roles.delete') && (
                <Box sx={{ display: 'flex', justifyContent: 'flex-end', px: 1, pb: 1 }}>
                  <IconButton size="small" aria-label={`Delete ${role.name}`} onClick={() => setDeleting(role)}>
                    <DeleteOutline fontSize="small" />
                  </IconButton>
                </Box>
              )}
            </Card>
          ))}
        </Box>
      </QueryState>

      {catalog.data && (
        <RoleEditorDialog open={editorOpen} role={selected} catalog={catalog.data} readOnly={selected ? !can('roles.update') : !can('roles.create')} onClose={() => setEditorOpen(false)} />
      )}
      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete role"
        message={`Delete the role "${deleting?.name}"? This cannot be undone.`}
        confirmLabel="Delete"
        destructive
        onConfirm={() => remove.mutateAsync(deleting!.id)}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}
