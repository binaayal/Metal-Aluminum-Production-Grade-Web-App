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

const REASON: Record<usersApi.LoginEvent['reason'], string> = { ok: 'signed in', bad_password: 'wrong password', unknown_email: 'unknown email', inactive: 'deactivated account' };

// Recent sign-in attempts, so the owner can spot guessing or a shared account
const SignInHistory: React.FC = () => {
  const { data: events = [] } = useQuery({ queryKey: ['users', 'login-events'], queryFn: () => usersApi.getLoginEvents({ limit: 50 }) });
  return (
    <div className="glass-panel" style={{ padding: '1.5rem' }}>
      <h2 style={{ fontSize: '1.125rem', fontWeight: 600, margin: '0 0 1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <History size={18} color="#38bdf8" /> Recent sign-ins
      </h2>
      {events.length === 0 ? (
        <div className="empty-state">No sign-in attempts recorded yet.</div>
      ) : (
        <div className="data-table-container">
          <table className="data-table responsive-table">
            <thead>
              <tr><th>When</th><th>Account</th><th>Result</th><th>From</th></tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id}>
                  <td data-label="When">{new Date(e.createdAt).toLocaleString()}</td>
                  <td data-label="Account">{e.userName ?? e.email}{e.userName && <div className="form-hint">{e.email}</div>}</td>
                  <td data-label="Result"><span className={`badge ${e.success ? 'badge-completed' : 'badge-cancelled'}`}>{REASON[e.reason] ?? e.reason}</span></td>
                  <td data-label="From" className="form-hint">{e.ip ?? '—'}{e.userAgent && <div title={e.userAgent}>{e.userAgent.slice(0, 60)}</div>}</td>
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
    <Modal isOpen onClose={onClose} title={`New password for ${user.name}`}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit} autoComplete="off">
        <div className="form-group">
          <label className="form-label" htmlFor="reset-pw">New password</label>
          <input id="reset-pw" type="password" className="form-input" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          <PasswordRules value={password} />
        </div>
        <p className="form-hint">They will be signed out on every device and must use this password next time. Tell them to change it.</p>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? 'Saving…' : 'Set password'}</button>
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
        title: 'User Provisioned',
        message: `${name} has been granted ${role} access.`
      });
    } catch (err: any) {
      if (err.fields) {
        const fieldMsgs = Object.entries(err.fields).map(([k, v]) => `${k}: ${v}`).join(' | ');
        setError(`${err.message} - ${fieldMsgs}`);
      } else {
        setError(err.message || 'Failed to create user');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRoleChange = async (userId: string, newRole: Role) => {
    try {
      await usersApi.updateUser(userId, { role: newRole });
      await queryClient.invalidateQueries({ queryKey: ['users'] });
      setToast({ id: Date.now().toString(), type: 'info', title: 'Role Updated', message: `Role changed to ${ROLE_LABELS[newRole]}. It applies on their next request.` });
    } catch (err: any) {
      setToast({ id: Date.now().toString(), type: 'error', title: 'Update Failed', message: err.message || 'Failed to change role' });
    }
  };

  const handleToggleActive = async (userId: string, currentActive: boolean) => {
    try {
      await usersApi.updateUser(userId, { active: !currentActive });
      await queryClient.invalidateQueries({ queryKey: ['users'] });
      setToast({
        id: Date.now().toString(),
        type: 'info',
        title: 'User Updated',
        message: `Account status updated.`
      });
    } catch (err: any) {
      setToast({
        id: Date.now().toString(),
        type: 'error',
        title: 'Update Error',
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
            <Users size={24} color="#38bdf8" /> User Account Management
          </h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem', marginTop: '0.25rem' }}>
            Provision Owner (Write) and Viewer (Read-only) user access (§1 System Admin decision).
          </p>
        </div>

        <button onClick={() => setIsModalOpen(true)} className="btn btn-primary">
          <Plus size={16} /> Provision User Account
        </button>
      </div>

      {/* Users Table */}
      <div className="glass-panel" style={{ padding: '1rem' }}>
        {isLoading ? (
          <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>Loading users...</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Full Name</th>
                  <th>Email Address</th>
                  <th>Role Tier</th>
                  <th>Account Status</th>
                  <th>Last sign-in</th>
                  <th>Actions</th>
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
                          aria-label={`Role for ${u.email}`}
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
                        <span className="badge badge-completed">Active</span>
                      ) : (
                        <span className="badge badge-cancelled">Deactivated</span>
                      )}
                    </td>
                    <td className="form-hint">{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : 'never'}</td>
                    <td>
                      {u.id === currentUser?.id ? (
                        // Backend also rejects self-deactivation; owners can't lock themselves out
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>You</span>
                      ) : (
                        <span style={{ display: 'inline-flex', gap: '0.25rem', flexWrap: 'wrap' }}>
                          <button
                            onClick={() => handleToggleActive(u.id, u.active)}
                            className={`btn ${u.active ? 'btn-danger' : 'btn-secondary'}`}
                            style={{ fontSize: '0.75rem', padding: '0.25rem 0.5rem' }}
                          >
                            {u.active ? 'Deactivate' : 'Reactivate'}
                          </button>
                          <button className="btn btn-ghost" style={{ fontSize: '0.75rem', padding: '0.25rem 0.5rem' }} onClick={() => setResetting({ id: u.id, name: u.name })}>
                            Reset password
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
          onDone={() => setToast({ id: Date.now().toString(), type: 'success', title: 'Password reset', message: `${resetting.name} has been signed out everywhere. Give them the new password in person.` })}
        />
      )}

      {/* Provision User Modal */}
      {isModalOpen && (
        <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title="Provision User Account">
          {error && (
            <div style={{ padding: '0.75rem', backgroundColor: 'rgba(244,63,94,0.15)', color: '#f87171', borderRadius: 'var(--radius-md)', marginBottom: '1rem', fontSize: '0.8125rem' }}>
              {error}
            </div>
          )}

          <form onSubmit={handleCreateUser} autoComplete="off">
            <div className="form-group">
              <label className="form-label">Full Name</label>
              <input
                type="text"
                required
                className="form-input"
                placeholder="e.g. Sarah Jenkins"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label className="form-label">Email Address</label>
              <input
                type="email"
                required
                className="form-input"
                placeholder="s.jenkins@metalworks.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label className="form-label">Initial Password</label>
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
              <label className="form-label">Role Assignment</label>
              <select
                className="form-select"
                value={role}
                onChange={(e) => setRole(e.target.value as any)}
              >
                <option value="owner">Owner (everything, including users, orders, jobs and finance)</option>
                <option value="finance">Finance (money in/out, transfers, approvals; not their own)</option>
                <option value="staff">Staff (log production runs and stock; submit expenses for approval)</option>
                <option value="viewer">Viewer (read-only operations screens)</option>
              </select>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.5rem' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setIsModalOpen(false)} disabled={submitting}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? 'Provisioning...' : 'Provision Account'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
