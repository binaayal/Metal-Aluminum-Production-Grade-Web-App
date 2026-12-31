import React from 'react';
import { Languages } from 'lucide-react';
import { LANGUAGE_NAMES, LOCALES, t, useLocale, type Locale } from '../../i18n';
import { useAuth } from '../../context/AuthContext';

// English / Amharic. Signed in, the choice is saved on your account and follows you
export const LanguageSwitcher: React.FC<{ compact?: boolean }> = ({ compact }) => {
  const locale = useLocale();
  const { changeLanguage } = useAuth();
  return (
    <label className="language-switcher" title={t('shell.language')} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem' }}>
      <Languages size={16} color="var(--text-muted)" aria-hidden />
      <select
        className="form-input"
        aria-label={t('shell.language')}
        value={locale}
        onChange={(e) => changeLanguage(e.target.value as Locale)}
        style={{ width: 'auto', padding: compact ? '0.25rem 0.5rem' : '0.375rem 0.625rem', fontSize: '0.8125rem' }}
      >
        {LOCALES.map((l) => (
          <option key={l} value={l} lang={l}>{LANGUAGE_NAMES[l]}</option>
        ))}
      </select>
    </label>
  );
};
