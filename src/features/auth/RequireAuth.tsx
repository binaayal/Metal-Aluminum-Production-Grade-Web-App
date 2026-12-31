import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import type { Permission } from '../../api/permissions';
import { t } from '../../i18n';

export const RequireAuth: React.FC<{ children: React.ReactNode; requireOwner?: boolean; permission?: Permission }> = ({
  children,
  requireOwner = false,
  permission
}) => {
  const { user, loading, isOwner, can, sessionEnded, signedOut } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', color: 'var(--text-muted)' }}>
        {t('auth.loadingState')}
      </div>
    );
  }

  if (!user) {
    // After Sign out, the next person starts at the dashboard, not on the previous user's page
    return <Navigate to="/login" state={signedOut ? undefined : { from: location, sessionEnded }} replace />;
  }

  if (permission && !can(permission)) {
    return (
      <div style={{ padding: '2rem', textAlign: 'center' }}>
        <h2 style={{ color: 'var(--accent-rose)' }}>{t('auth.forbidden.title')}</h2>
        <p style={{ color: 'var(--text-muted)', marginTop: '0.5rem' }}>{t('auth.forbidden.role')}</p>
      </div>
    );
  }

  if (requireOwner && !isOwner) {
    return (
      <div style={{ padding: '2rem', textAlign: 'center' }}>
        <h2 style={{ color: 'var(--accent-rose)' }}>{t('auth.forbidden.title')}</h2>
        <p style={{ color: 'var(--text-muted)', marginTop: '0.5rem' }}>
          {t('auth.forbidden.owner')}
        </p>
      </div>
    );
  }

  return <>{children}</>;
};
