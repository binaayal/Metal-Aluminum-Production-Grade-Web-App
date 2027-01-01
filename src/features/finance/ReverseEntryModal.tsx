import React, { useState } from 'react';
import { Modal } from '../../components/common/Modal';
import { formatETB, newIdempotencyKey } from '../../api/money';
import * as financeApi from '../../api/finance';
import type { FinanceEntry } from '../../api/finance';
import { t } from '../../i18n';
import { formatDate } from '../../i18n/format';

interface Props {
  entry: FinanceEntry;
  onClose: () => void;
  onDone: () => void;
}

// Posted entries are never edited: a correction is a linked reversal on the original date
export const ReverseEntryModal: React.FC<Props> = ({ entry, onClose, onDone }) => {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey] = useState(newIdempotencyKey); // same key on retry → no double reversal

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      await financeApi.reverseEntry(entry.id, { reason, idempotencyKey });
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message || t('fin.reverse.failed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={t('fin.reverse.title')}>
      <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>
        {t('fin.reverse.explain', { amount: formatETB(entry.amount), date: formatDate(entry.businessDate) })}
      </p>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <div className="form-group">
          <label className="form-label" htmlFor="reverse-reason">{t('common.reason')}</label>
          <textarea id="reverse-reason" className="form-input" required minLength={3} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-danger" disabled={submitting}>
            {submitting ? t('fin.reverse.reversing') : t('fin.reverse.submit')}
          </button>
        </div>
      </form>
    </Modal>
  );
};
