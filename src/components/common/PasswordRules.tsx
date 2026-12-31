import React from 'react';
import { t } from '../../i18n';

// Mirrors the server rules (backend/src/lib/passwords.ts); the server has the final say
export const passwordHint = () => t('auth.passwordHint');

export const PasswordRules: React.FC<{ value: string }> = ({ value }) => (
  <span className="form-hint" style={{ color: value && value.length < 12 ? '#fbbf24' : undefined }}>
    {passwordHint()}
    {value && value.length < 12 && t('auth.passwordMore', { count: 12 - value.length })}
  </span>
);
