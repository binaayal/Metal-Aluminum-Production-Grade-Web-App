import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import type { Permission } from '../../api/permissions';

export const RequireAuth: React.FC<{ children: React.ReactNode; requireOwner?: boolean; permission?: Permission }> = ({
  children,
  requireOwner = false,
  permission
}) => {
  const { user, loading, isOwner, can, sessionEnded } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', color: 'var(--text-muted)' }}>
        Loading authentication state...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location, sessionEnded }} replace />;
  }

  if (permission && !can(permission)) {
    return (
      <div style={{ padding: '2rem', textAlign: 'center' }}>
        <h2 style={{ color: 'var(--accent-rose)' }}>403 - Forbidden</h2>
        <p style={{ color: 'var(--text-muted)', marginTop: '0.5rem' }}>Your role doesn't have access to this page.</p>
      </div>
    );
  }

  if (requireOwner && !isOwner) {
    return (
      <div style={{ padding: '2rem', textAlign: 'center' }}>
        <h2 style={{ color: 'var(--accent-rose)' }}>403 - Forbidden</h2>
        <p style={{ color: 'var(--text-muted)', marginTop: '0.5rem' }}>
          This administrative route requires an Owner account. You are currently in Viewer mode.
        </p>
      </div>
    );
  }

  return <>{children}</>;
};
