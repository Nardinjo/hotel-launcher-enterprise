import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { CurrentUser, PermissionKey } from '@hle/shared';
import { authApi } from '../api/auth';
import { sessionStore } from '../services/session';

type Status = 'loading' | 'authenticated' | 'anonymous';

interface AuthContextValue {
  status: Status;
  user: CurrentUser | null;
  login: (email: string, password: string) => Promise<CurrentUser>;
  logout: () => Promise<void>;
  setUser: (user: CurrentUser) => void;
  can: (...permissions: PermissionKey[]) => boolean;
  canAny: (...permissions: PermissionKey[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<Status>(sessionStore.current ? 'authenticated' : 'loading');
  const [user, setUserState] = useState<CurrentUser | null>(sessionStore.current?.user ?? null);

  useEffect(() => {
    const unsubscribe = sessionStore.subscribe((session) => {
      setUserState(session?.user ?? null);
      setStatus(session ? 'authenticated' : 'anonymous');
      if (!session) queryClient.clear();
    });
    if (!sessionStore.current) {
      sessionStore.refresh().catch(() => setStatus('anonymous'));
    }
    return () => {
      unsubscribe();
    };
  }, [queryClient]);

  const login = useCallback(async (email: string, password: string) => {
    const session = await authApi.login({ email, password });
    sessionStore.set(session, false);
    return session.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      sessionStore.set(null);
    }
  }, []);

  const setUser = useCallback((u: CurrentUser) => sessionStore.updateUser(u), []);

  const value = useMemo<AuthContextValue>(() => {
    const granted = new Set(user?.permissions ?? []);
    return {
      status,
      user,
      login,
      logout,
      setUser,
      can: (...p) => p.every((x) => granted.has(x)),
      canAny: (...p) => p.some((x) => granted.has(x)),
    };
  }, [status, user, login, logout, setUser]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
