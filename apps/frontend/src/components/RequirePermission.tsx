import type { ReactNode } from 'react';
import type { PermissionKey } from '@hle/shared';
import { useAuth } from '../context/AuthContext';
import { ForbiddenPage } from '../pages/ForbiddenPage';

export function RequirePermission({ permissions, children }: { permissions: PermissionKey[]; children: ReactNode }) {
  const { can } = useAuth();
  return can(...permissions) ? <>{children}</> : <ForbiddenPage />;
}

/** Renders children only when every permission is held. */
export function Can({ permissions, children }: { permissions: PermissionKey[]; children: ReactNode }) {
  const { can } = useAuth();
  return can(...permissions) ? <>{children}</> : null;
}
