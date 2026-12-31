import React from 'react';

// Mirrors the server rules (backend/src/lib/passwords.ts); the server has the final say
export const PASSWORD_HINT = 'At least 12 characters. Not a common password, and not your name or email. A few unrelated words work well.';

export const PasswordRules: React.FC<{ value: string }> = ({ value }) => (
  <span className="form-hint" style={{ color: value && value.length < 12 ? '#fbbf24' : undefined }}>
    {PASSWORD_HINT}
    {value && value.length < 12 && ` (${12 - value.length} more)`}
  </span>
);
