import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { User } from '../types/domain';
import * as authApi from '../api/auth';
import { can as canDo, type Permission } from '../api/permissions';
import { SESSION_ENDED_EVENT } from '../api/client';
import { getLocale, setLocale, type Locale } from '../i18n';

interface AuthContextType {
  user: User | null;
  loading: boolean;
  isOwner: boolean;
  can: (permission: Permission) => boolean;
  isViewer: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  sessionEnded: boolean; // true after the server ended the session (idle, expired, password changed)
  changeLanguage: (locale: Locale) => void;
  signedOut: boolean; // true after the user pressed Sign out: the next sign-in starts at the dashboard
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [sessionEnded, setSessionEnded] = useState(false);
  const [signedOut, setSignedOut] = useState(false);

  // Any API call can learn the session is gone: sign out here, and the route guard
  // sends the user to sign in (and back afterwards)
  useEffect(() => {
    const onEnded = () => {
      setUser((current) => {
        if (current) setSessionEnded(true);
        return null;
      });
    };
    window.addEventListener(SESSION_ENDED_EVENT, onEnded);
    return () => window.removeEventListener(SESSION_ENDED_EVENT, onEnded);
  }, []);

  useEffect(() => {
    authApi
      .getCurrentUser()
      .then(async (u) => {
        if (u.locale) await setLocale(u.locale).catch(() => undefined); // the account's language wins on a fresh load
        setUser(u);
      })
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  const login = async (email: string, password: string) => {
    setLoading(true);
    try {
      const u = await authApi.login(email, password);
      setSessionEnded(false);
      setSignedOut(false);
      if (chosenBeforeSignIn.current && u.locale !== getLocale()) {
        // Picked on the sign-in page: that choice becomes the account's
        u.locale = getLocale();
        authApi.saveLocale(getLocale()).catch(() => undefined);
      } else if (u.locale) {
        await setLocale(u.locale).catch(() => undefined);
      }
      chosenBeforeSignIn.current = false;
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
      setSignedOut(true);
      setUser(null);
      setLoading(false);
    }
  };

  const chosenBeforeSignIn = useRef(false);
  const changeLanguage = (locale: Locale) => {
    void setLocale(locale);
    if (!user) {
      chosenBeforeSignIn.current = true;
      return;
    }
    setUser({ ...user, locale });
    authApi.saveLocale(locale).catch(() => undefined); // this browser keeps the choice even if saving fails
  };

  const isOwner = user?.role === 'owner';
  const can = (permission: Permission) => canDo(user?.role, permission);
  const isViewer = user?.role === 'viewer';

  return (
    <AuthContext.Provider value={{ user, loading, isOwner, can, isViewer, login, logout, sessionEnded, changeLanguage, signedOut }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider'); // i18n-ignore: developer error, not shown to users
  }
  return context;
};
