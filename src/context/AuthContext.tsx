/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { User, Space, ViewSpaceMode } from '../types/finance';
import { apiRequest, getStoredToken, setStoredToken } from '../services/api';

interface AuthContextType {
  user: User | null;
  space: Space | null;
  viewMode: ViewSpaceMode;
  isLoading: boolean;
  login: (identifier: string, password: string, keepConnected?: boolean) => Promise<void>;
  googleLogin: (credential: string, keepConnected: boolean) => Promise<void>;
  linkGoogle: (credential: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string, username?: string) => Promise<void>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
  updateProfile: (data: { name?: string; username?: string; initialMonth?: string }) => Promise<void>;
  setViewMode: (mode: ViewSpaceMode) => void;
  refreshUser: () => Promise<void>;
  createSpace: (name?: string) => Promise<Space>;
  regenerateInvite: () => Promise<Space>;
  joinSpace: (inviteCode: string) => Promise<Space>;
  unlinkSpace: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [space, setSpace] = useState<Space | null>(null);
  const [viewMode, setViewMode] = useState<ViewSpaceMode>('me');
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const refreshUser = async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setSpace(null);
      setIsLoading(false);
      return;
    }

    try {
      const res = await apiRequest<{ user: User; space: Space | null }>('/api/auth/me');
      setUser(res.user);
      setSpace(res.space);
    } catch (err) {
      console.warn('Sessão expirada:', err);
      setStoredToken(null);
      setUser(null);
      setSpace(null);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    refreshUser();
  }, []);

  const login = async (identifier: string, password: string, keepConnected: boolean = true) => {
    const res = await apiRequest<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ emailOrUsername: identifier, password }),
    });
    setStoredToken(res.token, keepConnected);
    setUser(res.user);
    await refreshUser();
  };

  const register = async (name: string, email: string, password: string, username?: string) => {
    const res = await apiRequest<{ token: string; user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password, username }),
    });
    setStoredToken(res.token);
    setUser(res.user);
    await refreshUser();
  };

  const googleLogin = async (credential: string, keepConnected: boolean) => {
    const res = await apiRequest<{ token: string; user: User }>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ credential }),
    });
    setStoredToken(res.token, keepConnected);
    setUser(res.user);
    await refreshUser();
  };

  const linkGoogle = async (credential: string, password: string) => {
    const { user } = await apiRequest<{ user: User }>('/api/auth/google/link', {
      method: 'POST',
      body: JSON.stringify({ credential, password }),
    });
    setUser(user);
  };

  const logout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      window.alert('Você será desconectado deste navegador, mas o servidor ainda não confirmou o encerramento da sessão.');
    }
    setStoredToken(null);
    setUser(null);
    setSpace(null);
    setViewMode('me');
  };

  const logoutAll = async () => {
    try {
      await apiRequest('/api/auth/logout-all', { method: 'POST' });
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Não foi possível revogar as sessões.');
      return;
    }
    setStoredToken(null);
    setUser(null);
    setSpace(null);
    setViewMode('me');
  };

  const updateProfile = async (data: { name?: string; username?: string; initialMonth?: string }) => {
    const res = await apiRequest<{ user: User }>('/api/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
    setUser(res.user);
  };

  const createSpace = async (name?: string) => {
    const res = await apiRequest<{ space: Space }>('/api/spaces/create', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
    setSpace(res.space);
    return res.space;
  };

  const regenerateInvite = async () => {
    const res = await apiRequest<{ space: Space }>('/api/spaces/regenerate-invite', {
      method: 'POST',
    });
    setSpace(res.space);
    return res.space;
  };

  const joinSpace = async (inviteCode: string) => {
    const res = await apiRequest<{ space: Space; message: string }>('/api/spaces/join', {
      method: 'POST',
      body: JSON.stringify({ inviteCode }),
    });
    setSpace(res.space);
    await refreshUser();
    return res.space;
  };

  const unlinkSpace = async () => {
    await apiRequest('/api/spaces/unlink', { method: 'POST' });
    setSpace(null);
    setViewMode('me');
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        space,
        viewMode,
        isLoading,
        login,
        googleLogin,
        linkGoogle,
        register,
        logout,
        logoutAll,
        updateProfile,
        setViewMode,
        refreshUser,
        createSpace,
        regenerateInvite,
        joinSpace,
        unlinkSpace,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth deve ser usado dentro de um AuthProvider');
  }
  return context;
}
