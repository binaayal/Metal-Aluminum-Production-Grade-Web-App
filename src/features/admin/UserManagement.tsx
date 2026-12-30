import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useOutletContext } from 'react-router-dom';
import { Plus, ShieldCheck, UserCheck, Users } from 'lucide-react';
import * as usersApi from '../../api/users';
import { RoleBadge } from '../../components/common/Badge';
import { Modal } from '../../components/common/Modal';
import { ToastMessage } from '../../components/common/Toast';
import { useAuth } from '../../context/AuthContext';
import { ROLE_LABELS } from '../../api/permissions';
import type { Role } from '../../types/domain';

export const UserManagement: React.FC = () => {
  const { setToast } = useOutletContext<{ setToast: (t: ToastMessage) => void }>();
  const queryClient = useQueryClient();
  const { user: currentUser } = useAuth();
  const [isModalOpen, setIsModalOpen] = useState(false);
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
                  <th>User ID</th>
                  <th>Full Name</th>
                  <th>Email Address</th>
                  <th>Role Tier</th>
                  <th>Account Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8125rem' }}>{u.id}</td>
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
                    <td>
                      {u.id === currentUser?.id ? (
                        // Backend also rejects self-deactivation; owners can't lock themselves out
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>You</span>
                      ) : (
                        <button
                          onClick={() => handleToggleActive(u.id, u.active)}
                          className={`btn ${u.active ? 'btn-danger' : 'btn-secondary'}`}
                          style={{ fontSize: '0.75rem', padding: '0.25rem 0.5rem' }}
                        >
                          {u.active ? 'Deactivate' : 'Reactivate'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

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
