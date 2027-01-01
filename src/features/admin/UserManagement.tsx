import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useOutletContext } from 'react-router-dom';
import { History, Plus, ShieldCheck, UserCheck, Users } from 'lucide-react';
import * as usersApi from '../../api/users';
import { RoleBadge } from '../../components/common/Badge';
import { Modal } from '../../components/common/Modal';
import { ToastMessage } from '../../components/common/Toast';
import { useAuth } from '../../context/AuthContext';
import { ROLE_LABELS } from '../../api/permissions';
import { PasswordRules } from '../../components/common/PasswordRules';
import type { Role } from '../../types/domain';
import { labelMap, t } from '../../i18n';
import { formatDateTime } from '../../i18n/format';

const REASON = labelMap<usersApi.LoginEvent['reason']>({ ok: 'admin.reason.ok', bad_password: 'admin.reason.bad_password', unknown_email: 'admin.reason.unknown_email', inactive: 'admin.reason.inactive' });

// Recent sign-in attempts, so the owner can spot guessing or a shared account
const SignInHistory: React.FC = () => {
  const { data: events = [] } = useQuery({ queryKey: ['users', 'login-events'], queryFn: () => usersApi.getLoginEvents({ limit: 50 }) });
  return (
    <div className="glass-panel" style={{ padding: '1.5rem' }}>
      <h2 style={{ fontSize: '1.125rem', fontWeight: 600, margin: '0 0 1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <History size={18} color="#38bdf8" /> {t('admin.signins.title')}
      </h2>
      {events.length === 0 ? (
        <div className="empty-state">{t('admin.signins.none')}</div>
      ) : (
        <div className="data-table-container">
          <table className="data-table responsive-table">
            <thead>
              <tr><th>{t('admin.signins.when')}</th><th>{t('admin.signins.account')}</th><th>{t('admin.signins.result')}</th><th>{t('admin.signins.from')}</th></tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id}>
                  <td data-label={t('admin.signins.when')}>{formatDateTime(e.createdAt)}</td>
                  <td data-label={t('admin.signins.account')}>{e.userName ?? e.email}{e.userName && <div className="form-hint">{e.email}</div>}</td>
                  <td data-label={t('admin.signins.result')}><span className={`badge ${e.success ? 'badge-completed' : 'badge-cancelled'}`}>{REASON[e.reason] ?? e.reason}</span></td>
                  <td data-label={t('admin.signins.from')} className="form-hint">{e.ip ?? '—'}{e.userAgent && <div title={e.userAgent}>{e.userAgent.slice(0, 60)}</div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

const ResetPasswordModal: React.FC<{ user: { id: string; name: string }; onClose: () => void; onDone: () => void }> = ({ user, onClose, onDone }) => {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      await usersApi.resetPassword(user.id, password);
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
      setSubmitting(false);
    }
  };
  return (
    <Modal isOpen onClose={onClose} title={t('admin.reset.title', { name: user.name })}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit} autoComplete="off">
        <div className="form-group">
          <label className="form-label" htmlFor="reset-pw">{t('auth.changePassword.new')}</label>
          <input id="reset-pw" type="password" className="form-input" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          <PasswordRules value={password} />
        </div>
        <p className="form-hint">{t('admin.reset.hint')}</p>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? t('common.saving') : t('admin.reset.submit')}</button>
        </div>
      </form>
    </Modal>
  );
};

export const UserManagement: React.FC = () => {
  const { setToast } = useOutletContext<{ setToast: (t: ToastMessage) => void }>();
  const queryClient = useQueryClient();
  const { user: currentUser } = useAuth();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [resetting, setResetting] = useState<{ id: string; name: string } | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>('viewer');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const { data: users = [], isLoading, refetch } = useQuery({
    queryKey: ['users'],
    queryFn: () => usersApi.getUsers(),
    staleTime: 30_000 // 30 seconds — allows manual refresh pattern while still enabling fresh data after mutations
  });

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');

    try {
      await usersApi.createUser({ name, email, password, role });
      await queryClient.invalidateQueries({ queryKey: ['users'] });
      setIsModalOpen(false);
      setName('');
      setEmail('');
      setPassword('');
      setRole('viewer');
      setToast({
        id: Date.now().toString(),
        type: 'success',
        title: t('admin.created.title'),
        message: t('admin.created.message', { name, role: ROLE_LABELS[role] })
      });
    } catch (err: any) {
      if (err.fields) {
        const fieldMsgs = Object.values(err.fields).join(' | ');
        setError(`${err.message} - ${fieldMsgs}`);
      } else {
        setError(err.message || t('admin.createFailed'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRoleChange = async (userId: string, newRole: Role) => {
    try {
      await usersApi.updateUser(userId, { role: newRole });
      await queryClient.invalidateQueries({ queryKey: ['users'] });
      setToast({ id: Date.now().toString(), type: 'info', title: t('admin.roleUpdated'), message: t('admin.roleUpdatedMessage', { role: ROLE_LABELS[newRole] }) });
    } catch (err: any) {
      setToast({ id: Date.now().toString(), type: 'error', title: t('admin.updateFailed'), message: err.message || t('admin.roleFailed') });
    }
  };

  const handleTogglePartner = async (u: { id: string; name: string; isPartner?: boolean }) => {
    try {
      await usersApi.updateUser(u.id, { isPartner: !u.isPartner });
      await queryClient.invalidateQueries({ queryKey: ['users'] });
      await queryClient.invalidateQueries({ queryKey: ['finance'] });
      setToast({ id: Date.now().toString(), type: 'info', title: t('admin.userUpdated'), message: t(u.isPartner ? 'admin.partnerOff' : 'admin.partnerOn', { name: u.name }) });
    } catch (err: any) {
      setToast({ id: Date.now().toString(), type: 'error', title: t('admin.updateError'), message: err.message });
    }
  };

  const handleToggleActive = async (userId: string, currentActive: boolean) => {
    try {
      await usersApi.updateUser(userId, { active: !currentActive });
      await queryClient.invalidateQueries({ queryKey: ['users'] });
      setToast({
        id: Date.now().toString(),
        type: 'info',
        title: t('admin.userUpdated'),
        message: t('admin.userUpdatedMessage')
      });
    } catch (err: any) {
      setToast({
        id: Date.now().toString(),
        type: 'error',
        title: t('admin.updateError'),
        message: err.message
      });
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {/* Header Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h1 style={{ fontSize: '1.75rem', fontWeight: 700, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
            <Users size={24} color="#38bdf8" /> {t('admin.title')}
          </h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem', marginTop: '0.25rem' }}>
            {t('admin.subtitle')}
          </p>
        </div>

        <button onClick={() => setIsModalOpen(true)} className="btn btn-primary">
          <Plus size={16} /> {t('admin.provision')}
        </button>
      </div>

      {/* Users Table */}
      <div className="glass-panel" style={{ padding: '1rem' }}>
        {isLoading ? (
          <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>{t('admin.loading')}</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('admin.col.name')}</th>
                  <th>{t('admin.col.email')}</th>
                  <th>{t('admin.col.role')}</th>
                  <th>{t('admin.col.status')}</th>
                  <th title={t('admin.partnerHint')}>{t('admin.col.partner')}</th>
                  <th>{t('admin.col.lastSignIn')}</th>
                  <th>{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td style={{ fontWeight: 600 }}>{u.name}</td>
                    <td>{u.email}</td>
                    <td>
                      {u.id === currentUser?.id ? (
                        <RoleBadge role={u.role} />
                      ) : (
                        <select
                          className="form-select"
                          aria-label={t('admin.roleFor', { email: u.email })}
                          value={u.role}
                          onChange={(e) => handleRoleChange(u.id, e.target.value as Role)}
                          style={{ width: '130px', padding: '0.25rem 0.5rem', fontSize: '0.8125rem' }}
                        >
                          {(Object.keys(ROLE_LABELS) as Role[]).map((r) => (
                            <option key={r} value={r}>
                              {ROLE_LABELS[r]}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td>
                      {u.active ? (
                        <span className="badge badge-completed">{t('common.active')}</span>
                      ) : (
                        <span className="badge badge-cancelled">{t('admin.deactivated')}</span>
                      )}
                    </td>
                    <td data-label={t('admin.col.partner')}>
                      <input type="checkbox" checked={!!u.isPartner} aria-label={t('admin.partnerFor', { name: u.name })} onChange={() => handleTogglePartner(u)} />
                    </td>
                    <td className="form-hint">{u.lastLoginAt ? formatDateTime(u.lastLoginAt) : t('admin.never')}</td>
                    <td>
                      {u.id === currentUser?.id ? (
                        // Backend also rejects self-deactivation; owners can't lock themselves out
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>{t('admin.you')}</span>
                      ) : (
                        <span style={{ display: 'inline-flex', gap: '0.25rem', flexWrap: 'wrap' }}>
                          <button
                            onClick={() => handleToggleActive(u.id, u.active)}
                            className={`btn ${u.active ? 'btn-danger' : 'btn-secondary'}`}
                            style={{ fontSize: '0.75rem', padding: '0.25rem 0.5rem' }}
                          >
                            {u.active ? t('admin.deactivate') : t('admin.reactivate')}
                          </button>
                          <button className="btn btn-ghost" style={{ fontSize: '0.75rem', padding: '0.25rem 0.5rem' }} onClick={() => setResetting({ id: u.id, name: u.name })}>
                            {t('admin.resetPassword')}
                          </button>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <SignInHistory />

      {resetting && (
        <ResetPasswordModal
          user={resetting}
          onClose={() => setResetting(null)}
          onDone={() => setToast({ id: Date.now().toString(), type: 'success', title: t('admin.passwordReset'), message: t('admin.passwordResetMessage', { name: resetting.name }) })}
        />
      )}

      {/* Provision User Modal */}
      {isModalOpen && (
        <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title={t('admin.provision')}>
          {error && (
            <div style={{ padding: '0.75rem', backgroundColor: 'rgba(244,63,94,0.15)', color: '#f87171', borderRadius: 'var(--radius-md)', marginBottom: '1rem', fontSize: '0.8125rem' }}>
              {error}
            </div>
          )}

          <form onSubmit={handleCreateUser} autoComplete="off">
            <div className="form-group">
              <label className="form-label">{t('admin.col.name')}</label>
              <input
                type="text"
                required
                className="form-input"
                placeholder={t('admin.form.namePlaceholder')}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label className="form-label">{t('admin.col.email')}</label>
              <input
                type="email"
                required
                className="form-input"
                placeholder={t('admin.form.emailPlaceholder')}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label className="form-label">{t('admin.form.password')}</label>
              <input
                type="password"
                required
                autoComplete="new-password"
                className="form-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <PasswordRules value={password} />
            </div>

            <div className="form-group">
              <label className="form-label">{t('admin.form.role')}</label>
              <select
                className="form-select"
                value={role}
                onChange={(e) => setRole(e.target.value as any)}
              >
                <option value="owner">{t('admin.form.role.owner')}</option>
                <option value="finance">{t('admin.form.role.finance')}</option>
                <option value="staff">{t('admin.form.role.staff')}</option>
                <option value="viewer">{t('admin.form.role.viewer')}</option>
              </select>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.5rem' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setIsModalOpen(false)} disabled={submitting}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? t('admin.form.provisioning') : t('admin.form.submit')}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
