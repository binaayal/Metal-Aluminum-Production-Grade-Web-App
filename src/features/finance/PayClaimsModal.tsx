import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Modal } from '../../components/common/Modal';
import { formatETB } from '../../api/money';
import { localDate } from '../../api/dates';
import * as financeApi from '../../api/finance';
import type { FinanceEntry, PaymentMethod } from '../../api/finance';
import { t } from '../../i18n';
import { DateInput } from '../../components/common/DateInput';

// Pay back one or more approved out-of-pocket claims from one account
export const PayClaimsModal: React.FC<{ claims: FinanceEntry[]; onClose: () => void; onDone: (count: number) => void }> = ({ claims, onClose, onDone }) => {
  const { data: accounts = [] } = useQuery({ queryKey: ['finance', 'account-options'], queryFn: financeApi.getAccountOptions });
  const [accountId, setAccountId] = useState('');
  const [paidOn, setPaidOn] = useState(localDate(0));
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const total = claims.reduce((sum, c) => sum + c.amount, 0);
  const people = [...new Set(claims.map((c) => c.paidBy))].join(', ');
  const latestSpend = claims.map((c) => c.spentOn ?? c.businessDate).sort().at(-1)!;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accountId) return setError(t('fin.claims.chooseAccount'));
    setSubmitting(true);
    setError('');
    try {
      await financeApi.payClaims({ entryIds: claims.map((c) => c.id), accountId, paidOn, paymentMethod });
      onDone(claims.length);
      onClose();
    } catch (err: any) {
      setError(err.message);
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={claims.length === 1 ? t('fin.claims.titleOne') : t('fin.claims.titleMany', { count: claims.length })}>
      {error && <div className="form-error-banner">{error}</div>}
      <p className="form-hint" style={{ marginBottom: '1rem' }}>
        {t('fin.claims.explain', { amount: formatETB(total), people })}
      </p>
      <form onSubmit={submit}>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="claim-account">{t('fin.entry.paidFrom')}</label>
            <select id="claim-account" className="form-select" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">{t('orders.pay.chooseAccountOption')}</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="claim-date">{t('fin.claims.paymentDate')}</label>
            <DateInput id="claim-date" className="form-input" min={latestSpend} max={localDate(0)} value={paidOn} onChange={(v) => setPaidOn(v)} />
          </div>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="claim-method">{t('orders.pay.method')}</label>
          <select id="claim-method" className="form-select" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}>
            {Object.entries(financeApi.PAYMENT_METHOD_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? t('fin.claims.paying') : t('fin.claims.pay', { amount: formatETB(total) })}</button>
        </div>
      </form>
    </Modal>
  );
};
