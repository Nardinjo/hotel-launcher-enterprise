import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateRoleRequest, CreateUserRequest, UpdateRoleRequest, UpdateUserRequest } from '@hle/shared';
import { auditApi, type AuditListParams } from '../api/audit';
import { authApi } from '../api/auth';
import { rolesApi } from '../api/roles';
import { usersApi, type UserListParams } from '../api/users';

export const queryKeys = {
  users: ['users'] as const,
  userList: (p: UserListParams) => ['users', 'list', p] as const,
  roles: ['roles'] as const,
  permissions: ['permissions'] as const,
  audit: ['audit'] as const,
  auditList: (p: AuditListParams) => ['audit', 'list', p] as const,
  auditActions: ['audit', 'actions'] as const,
  sessions: ['sessions'] as const,
};

export const useUserList = (p: UserListParams) =>
  useQuery({ queryKey: queryKeys.userList(p), queryFn: () => usersApi.list(p), placeholderData: keepPreviousData });

export const useRoles = (enabled = true) => useQuery({ queryKey: queryKeys.roles, queryFn: rolesApi.list, enabled });
export const usePermissionCatalog = () => useQuery({ queryKey: queryKeys.permissions, queryFn: rolesApi.permissions, staleTime: Infinity });

export const useAuditList = (p: AuditListParams, enabled = true) =>
  useQuery({ queryKey: queryKeys.auditList(p), queryFn: () => auditApi.list(p), placeholderData: keepPreviousData, enabled });
export const useAuditActions = () => useQuery({ queryKey: queryKeys.auditActions, queryFn: auditApi.actions, staleTime: 60_000 });

export const useSessions = () => useQuery({ queryKey: queryKeys.sessions, queryFn: authApi.sessions });

function useInvalidate() {
  const qc = useQueryClient();
  return (...keys: readonly (readonly unknown[])[]) => Promise.all(keys.map((queryKey) => qc.invalidateQueries({ queryKey })));
}

export function useUserMutations() {
  const invalidate = useInvalidate();
  const done = () => invalidate(queryKeys.users, queryKeys.roles, queryKeys.audit);
  return {
    create: useMutation({ mutationFn: (b: CreateUserRequest) => usersApi.create(b), onSuccess: done }),
    update: useMutation({ mutationFn: ({ id, body }: { id: string; body: UpdateUserRequest }) => usersApi.update(id, body), onSuccess: done }),
    remove: useMutation({ mutationFn: (id: string) => usersApi.remove(id), onSuccess: done }),
    resetPassword: useMutation({
      mutationFn: ({ id, password, mustChangePassword }: { id: string; password: string; mustChangePassword: boolean }) =>
        usersApi.resetPassword(id, password, mustChangePassword),
      onSuccess: done,
    }),
    unlock: useMutation({ mutationFn: (id: string) => usersApi.unlock(id), onSuccess: done }),
    resetTwoFactor: useMutation({ mutationFn: (id: string) => usersApi.resetTwoFactor(id), onSuccess: done }),
    revokeSessions: useMutation({ mutationFn: (id: string) => usersApi.revokeSessions(id), onSuccess: done }),
  };
}

export function useRoleMutations() {
  const invalidate = useInvalidate();
  const done = () => invalidate(queryKeys.roles, queryKeys.users, queryKeys.audit);
  return {
    create: useMutation({ mutationFn: (b: CreateRoleRequest) => rolesApi.create(b), onSuccess: done }),
    update: useMutation({ mutationFn: ({ id, body }: { id: string; body: UpdateRoleRequest }) => rolesApi.update(id, body), onSuccess: done }),
    remove: useMutation({ mutationFn: (id: string) => rolesApi.remove(id), onSuccess: done }),
  };
}
