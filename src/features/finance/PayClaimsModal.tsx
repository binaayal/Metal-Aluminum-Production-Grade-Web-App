import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Modal } from '../../components/common/Modal';
import { formatETB } from '../../api/money';
import { localDate } from '../../api/dates';
import * as financeApi from '../../api/finance';
import type { FinanceEntry, PaymentMethod } from '../../api/finance';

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
    if (!accountId) return setError('Choose the account the money is paid from.');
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
    <Modal isOpen onClose={onClose} title={claims.length === 1 ? 'Pay back claim' : `Pay back ${claims.length} claims`}>
      {error && <div className="form-error-banner">{error}</div>}
      <p className="form-hint" style={{ marginBottom: '1rem' }}>
        {formatETB(total)} to {people}. It counts as spent on the payment date.
      </p>
      <form onSubmit={submit}>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="claim-account">Paid from</label>
            <select id="claim-account" className="form-select" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">Choose account</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="claim-date">Payment date</label>
            <input id="claim-date" type="date" className="form-input" min={latestSpend} max={localDate(0)} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
          </div>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="claim-method">Payment method</label>
          <select id="claim-method" className="form-select" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}>
            {Object.entries(financeApi.PAYMENT_METHOD_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? 'Paying…' : `Pay ${formatETB(total)}`}</button>
        </div>
      </form>
    </Modal>
  );
};
