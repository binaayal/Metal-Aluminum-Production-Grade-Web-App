import React from 'react';
import type { Role } from '../../types/domain';
import { ROLE_BADGES, statusLabel } from '../../i18n/labels';

interface BadgeProps {
  status: string;
  className?: string;
}

export const StatusBadge: React.FC<BadgeProps> = ({ status, className = '' }) => {
  const normalized = status.toLowerCase().replace(/\s+/g, '_');
  return (
    <span className={`badge badge-${normalized} ${className}`}>
      <span className="badge-dot" />
      {statusLabel(status)}
    </span>
  );
};

export const RoleBadge: React.FC<{ role: Role }> = ({ role }) => {
  return <span className={`badge badge-${role}`}>{ROLE_BADGES[role]}</span>;
};
