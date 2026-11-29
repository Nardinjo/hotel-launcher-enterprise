import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { isTwoFactorChallenge, type CurrentUser, type PermissionKey, type TwoFactorChallenge } from '@hle/shared';
import { authApi } from '../api/auth';
import { sessionStore } from '../services/session';

type Status = 'loading' | 'authenticated' | 'anonymous';

interface AuthContextValue {
  status: Status;
  user: CurrentUser | null;
  /** Signs in, or returns the challenge to answer with `completeTwoFactor`. */
  login: (email: string, password: string) => Promise<CurrentUser | TwoFactorChallenge>;
  completeTwoFactor: (challengeToken: string, code: string) => Promise<CurrentUser>;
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
    const result = await authApi.login({ email, password });
    if (isTwoFactorChallenge(result)) return result;
    sessionStore.set(result, false);
    return result.user;
  }, []);

  const completeTwoFactor = useCallback(async (challengeToken: string, code: string) => {
    const session = await authApi.loginTwoFactor(challengeToken, code);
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
      completeTwoFactor,
      logout,
      setUser,
      can: (...p) => p.every((x) => granted.has(x)),
      canAny: (...p) => p.some((x) => granted.has(x)),
    };
  }, [status, user, login, completeTwoFactor, logout, setUser]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
