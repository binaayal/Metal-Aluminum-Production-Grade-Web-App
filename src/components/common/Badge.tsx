import React from 'react';
import type { Role } from '../../types/domain';

interface BadgeProps {
  status: string;
  className?: string;
}

export const StatusBadge: React.FC<BadgeProps> = ({ status, className = '' }) => {
  const normalized = status.toLowerCase().replace(/\s+/g, '_');
  return (
    <span className={`badge badge-${normalized} ${className}`}>
      <span className="badge-dot" />
      {status}
    </span>
  );
};

const ROLE_BADGE_TEXT: Record<Role, string> = {
  owner: '👑 Owner (Write)',
  finance: '💰 Finance',
  staff: '🔧 Staff',
  viewer: '👁️ Viewer (Read-Only)'
};

export const RoleBadge: React.FC<{ role: Role }> = ({ role }) => {
  return <span className={`badge badge-${role}`}>{ROLE_BADGE_TEXT[role]}</span>;
};
