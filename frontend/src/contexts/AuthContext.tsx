'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from 'react';
import { subscribeUnauthorized } from '@/lib/apiClient';
import { authService } from '@/services/auth.service';
import type { UserDto } from '@/types/api';

interface AuthContextValue {
  user: UserDto | null;
  isLoading: boolean;
  sessionExpired: boolean;
  clearSessionExpired: () => void;
  refreshUser: () => Promise<UserDto | null>;
  login: (input: { email: string; password: string }) => Promise<UserDto>;
  register: (input: { name: string; email: string; password: string }) => Promise<UserDto>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);

  const refreshUser = useCallback(async (): Promise<UserDto | null> => {
    try {
      const res = await authService.me();
      setUser(res.user);
      setSessionExpired(false);
      return res.user;
    } catch {
      setUser(null);
      return null;
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    return subscribeUnauthorized(() => {
      setUser((prev) => {
        if (prev !== null) {
          setSessionExpired(true);
        }
        return null;
      });
    });
  }, []);

  const login = useCallback(async (input: { email: string; password: string }) => {
    const res = await authService.login(input);
    setUser(res.user);
    setSessionExpired(false);
    return res.user;
  }, []);

  const register = useCallback(
    async (input: { name: string; email: string; password: string }) => {
      const res = await authService.register(input);
      setUser(res.user);
      setSessionExpired(false);
      return res.user;
    },
    []
  );

  const logout = useCallback(async () => {
    try {
      await authService.logout();
    } finally {
      setUser(null);
      setSessionExpired(false);
    }
  }, []);

  const clearSessionExpired = useCallback(() => {
    setSessionExpired(false);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      sessionExpired,
      clearSessionExpired,
      refreshUser,
      login,
      register,
      logout
    }),
    [user, isLoading, sessionExpired, clearSessionExpired, refreshUser, login, register, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
