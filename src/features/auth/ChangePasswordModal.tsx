import React, { useState } from 'react';
import { Modal } from '../../components/common/Modal';
import { PasswordRules } from '../../components/common/PasswordRules';
import * as usersApi from '../../api/users';

// Any signed-in user: change your own password (your other sessions are signed out)
export const ChangePasswordModal: React.FC<{ onClose: () => void; onDone: () => void }> = ({ onClose, onDone }) => {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next !== confirm) return setError('The new passwords do not match.');
    setSubmitting(true);
    setError('');
    try {
      await usersApi.changeOwnPassword(current, next);
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title="Change your password">
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <div className="form-group">
          <label className="form-label" htmlFor="pw-current">Current password</label>
          <input id="pw-current" type="password" className="form-input" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="pw-new">New password</label>
          <input id="pw-new" type="password" className="form-input" autoComplete="new-password" required value={next} onChange={(e) => setNext(e.target.value)} />
          <PasswordRules value={next} />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="pw-confirm">New password again</label>
          <input id="pw-confirm" type="password" className="form-input" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </div>
        <p className="form-hint">You stay signed in here; any other devices you're signed in on are signed out.</p>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? 'Saving…' : 'Change password'}</button>
        </div>
      </form>
    </Modal>
  );
};
