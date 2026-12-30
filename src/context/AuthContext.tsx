import React, { createContext, useContext, useEffect, useState } from 'react';
import { User } from '../types/domain';
import * as authApi from '../api/auth';
import { can as canDo, type Permission } from '../api/permissions';

interface AuthContextType {
  user: User | null;
  loading: boolean;
  isOwner: boolean;
  can: (permission: Permission) => boolean;
  isViewer: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    authApi
      .getCurrentUser()
      .then((u) => setUser(u))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  const login = async (email: string, password: string) => {
    setLoading(true);
    try {
      const u = await authApi.login(email, password);
      setUser(u);
    } finally {
      setLoading(false);
    }
  };

  const logout = async () => {
    setLoading(true);
    try {
      await authApi.logout();
    } catch (err) {
      console.warn('Logout API failed, but clearing local session anyway', err);
    } finally {
      setUser(null);
      setLoading(false);
    }
  };

  const isOwner = user?.role === 'owner';
  const can = (permission: Permission) => canDo(user?.role, permission);
  const isViewer = user?.role === 'viewer';

  return (
    <AuthContext.Provider value={{ user, loading, isOwner, can, isViewer, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
