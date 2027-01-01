import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useOutletContext } from 'react-router-dom';
import { PiggyBank, Plus, Tags } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { ToastMessage } from '../../components/common/Toast';
import { useAuth } from '../../context/AuthContext';
import { invalidateAfter } from '../../api/invalidation';
import { localDate } from '../../api/dates';
import { formatSantim, parseETB } from '../../api/money';
import * as financeApi from '../../api/finance';
import type { BudgetRow } from '../../api/finance';
import { Money } from './EntryTable';
import { t } from '../../i18n';
import { MonthInput } from '../../components/common/DateInput';

const BudgetCell: React.FC<{ row: BudgetRow; canEdit: boolean; onSave: (amount: number) => Promise<void> }> = ({ row, canEdit, onSave }) => {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(row.budget === null ? '' : formatSantim(row.budget));
  const [error, setError] = useState('');
  if (!editing) {
    return (
      <span style={{ display: 'inline-flex', gap: '0.5rem', alignItems: 'center' }}>
        {row.budget === null ? <span className="form-hint">{t('fin.bud.noBudget')}</span> : <Money santim={row.budget} />}
        {canEdit && (
          <button className="btn btn-ghost" style={{ fontSize: '0.75rem', padding: '0.125rem 0.375rem' }} onClick={() => setEditing(true)}>
            {row.budget === null ? t('orders.detail.set') : t('orders.detail.change')}
          </button>
        )}
      </span>
    );
  }
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseETB(text);
    if (amount === null) return setError(t('fin.bud.enterAmount'));
    try {
      await onSave(amount);
      setEditing(false);
    } catch (err: any) {
      setError(err.message);
    }
  };
  return (
    <form onSubmit={save} style={{ display: 'inline-flex', gap: '0.375rem', alignItems: 'center' }}>
      <input className="form-input" inputMode="decimal" aria-label={t('fin.bud.budgetFor', { category: row.categoryName })} autoFocus value={text} onChange={(e) => setText(e.target.value)} style={{ width: '130px', padding: '0.25rem 0.5rem' }} />
      <button type="submit" className="btn btn-primary" style={{ fontSize: '0.75rem', padding: '0.25rem 0.5rem' }}>
        {t('common.save')}
      </button>
      <button type="button" className="btn btn-ghost" style={{ fontSize: '0.75rem', padding: '0.25rem 0.5rem' }} onClick={() => setEditing(false)}>
        {t('common.cancel')}
      </button>
      {error && <span className="form-error">{error}</span>}
    </form>
  );
};

const AddCategoryModal: React.FC<{ onClose: () => void; onDone: () => void }> = ({ onClose, onDone }) => {
  const [name, setName] = useState('');
  const [subs, setSubs] = useState('');
  const [requiresDescription, setRequiresDescription] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const subcategories = subs.split(',').map((s) => s.trim()).filter(Boolean);
    if (subcategories.length === 0) return setError(t('fin.bud.addSub'));
    try {
      await financeApi.createCategory({ name, requiresDescription, subcategories });
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    }
  };
  return (
    <Modal isOpen onClose={onClose} title={t('fin.bud.addCatTitle')}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <div className="form-group">
          <label className="form-label" htmlFor="cat-name">{t('fin.bud.catName')}</label>
          <input id="cat-name" className="form-input" required minLength={2} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="cat-subs">{t('fin.bud.subs')}</label>
          <input id="cat-subs" className="form-input" required placeholder={t('fin.bud.subsPlaceholder')} value={subs} onChange={(e) => setSubs(e.target.value)} />
        </div>
        <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', fontSize: '0.875rem' }}>
          <input type="checkbox" checked={requiresDescription} onChange={(e) => setRequiresDescription(e.target.checked)} /> {t('fin.bud.requireDesc')}
        </label>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary">
            {t('fin.bud.addCat')}
          </button>
        </div>
      </form>
    </Modal>
  );
};

export const BudgetsPage: React.FC = () => {
  const { can } = useAuth();
  const { setToast } = useOutletContext<{ setToast: (t: ToastMessage) => void }>();
  const queryClient = useQueryClient();
  const [month, setMonth] = useState(localDate(0).slice(0, 7));
  const [adding, setAdding] = useState(false);
  const [newSub, setNewSub] = useState<Record<string, string>>({});
  const isOwner = can('manageFinanceSetup');

  const { data: rows = [], isLoading } = useQuery({ queryKey: ['finance', 'budgets', month], queryFn: () => financeApi.getBudgets(month), staleTime: 30_000 });
  const { data: categories = [] } = useQuery({ queryKey: ['finance', 'categories', 'all'], queryFn: () => financeApi.getCategories(true), enabled: isOwner });

  const refresh = () => invalidateAfter(queryClient, 'finance');
  const fail = (err: any) => setToast({ id: Date.now().toString(), type: 'error', title: t('common.notSaved'), message: err.message });
  const totals = rows.reduce((sum, r) => ({ budget: sum.budget + (r.budget ?? 0), spent: sum.spent + r.spent, committed: sum.committed + r.committed }), { budget: 0, spent: 0, committed: 0 });

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">
            <PiggyBank size={24} color="#fbbf24" /> {t('fin.bud.title')}
          </h1>
          <p className="page-subtitle">{t('fin.bud.subtitle')}</p>
        </div>
        <div className="page-actions">
          <MonthInput aria-label={t('fin.bud.month')} value={month} onChange={(v) => v && setMonth(v)} style={{ width: '170px' }} />
        </div>
      </div>

      <div className="glass-panel" style={{ padding: '1rem' }}>
        {isLoading ? (
          <div className="empty-state">{t('common.loading')}</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table responsive-table">
              <thead>
                <tr>
                  <th>{t('common.category')}</th>
                  <th>{t('fin.bud.budget')}</th>
                  <th style={{ textAlign: 'right' }}>{t('fin.bud.spent')}</th>
                  <th style={{ textAlign: 'right' }}>{t('fin.bud.committed')}</th>
                  <th style={{ textAlign: 'right' }}>{t('fin.bud.remaining')}</th>
                  <th>{t('fin.bud.used')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.categoryId}>
                    <td data-label={t('common.category')} style={{ fontWeight: 600 }}>
                      {r.categoryName} {!r.active && <span className="badge badge-cancelled">{t('common.inactive')}</span>}
                    </td>
                    <td data-label={t('fin.bud.budget')}>
                      <BudgetCell
                        row={r}
                        canEdit={isOwner}
                        onSave={async (amount) => {
                          await financeApi.setBudget({ categoryId: r.categoryId, month, amount });
                          refresh();
                        }}
                      />
                    </td>
                    <td data-label={t('fin.bud.spent')} style={{ textAlign: 'right' }}>
                      <Money santim={r.spent} />
                    </td>
                    <td data-label={t('fin.bud.committed')} style={{ textAlign: 'right' }}>
                      <Money santim={r.committed} />
                    </td>
                    <td data-label={t('fin.bud.remaining')} style={{ textAlign: 'right' }}>
                      {r.remaining === null ? <span className="form-hint">—</span> : <Money santim={r.remaining} />}
                    </td>
                    <td data-label={t('fin.bud.used')}>
                      {r.usedRatio !== null && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <div className={`usage-bar ${r.over ? 'over' : r.warning ? 'warning' : ''}`}>
                            <div style={{ width: `${Math.min(100, Math.round(r.usedRatio * 100))}%` }} />
                          </div>
                          <span style={{ fontSize: '0.75rem', fontWeight: 600 }}>{Math.round(r.usedRatio * 100)}%</span>
                          {r.over && <span className="badge badge-cancelled">{t('fin.bud.over')}</span>}
                          {r.warning && <span className="badge badge-pending">80%+</span>}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td style={{ fontWeight: 600 }}>{t('common.total')}</td>
                  <td>
                    <Money santim={totals.budget} />
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <Money santim={totals.spent} />
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <Money santim={totals.committed} />
                  </td>
                  <td colSpan={2}></td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {isOwner && (
        <div className="glass-panel" style={{ padding: '1rem' }}>
          <div className="page-header" style={{ marginBottom: '1rem' }}>
            <h2 className="section-title" style={{ margin: 0 }}>
              <Tags size={18} color="#38bdf8" /> {t('fin.bud.categories')}
            </h2>
            <button className="btn btn-secondary" onClick={() => setAdding(true)}>
              <Plus size={16} /> {t('fin.bud.addCat')}
            </button>
          </div>
          <p className="form-hint" style={{ marginBottom: '1rem' }}>
            {t('fin.bud.neverDeleted')}
          </p>
          <div style={{ display: 'grid', gap: '0.75rem' }}>
            {categories.map((c) => (
              <div key={c.id} className="category-card" style={{ opacity: c.active ? 1 : 0.6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <strong>
                    {c.name} {c.requiresDescription && <span className="form-hint">{t('fin.bud.descRequired')}</span>}
                  </strong>
                  <button
                    className="btn btn-ghost"
                    style={{ fontSize: '0.75rem' }}
                    onClick={() => financeApi.setCategoryActive(c.id, !c.active).then(refresh, fail)}
                  >
                    {c.active ? t('admin.deactivate') : t('admin.reactivate')}
                  </button>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.375rem', marginTop: '0.5rem', alignItems: 'center' }}>
                  {c.subcategories.map((s) => (
                    <button
                      key={s.id}
                      className={`badge ${s.active ? 'badge-completed' : 'badge-cancelled'}`}
                      style={{ cursor: 'pointer', textTransform: 'none' }}
                      title={s.active ? t('fin.bud.clickDeactivate') : t('fin.bud.clickReactivate')}
                      onClick={() => financeApi.setSubcategoryActive(s.id, !s.active).then(refresh, fail)}
                    >
                      {s.name}
                    </button>
                  ))}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const name = (newSub[c.id] || '').trim();
                      if (!name) return;
                      financeApi.addSubcategory(c.id, name).then(() => {
                        setNewSub((n) => ({ ...n, [c.id]: '' }));
                        refresh();
                      }, fail);
                    }}
                    style={{ display: 'inline-flex', gap: '0.25rem' }}
                  >
                    <input
                      className="form-input"
                      aria-label={t('fin.bud.newSubFor', { category: c.name })}
                      placeholder={t('fin.bud.newSubPlaceholder')}
                      value={newSub[c.id] || ''}
                      onChange={(e) => setNewSub((n) => ({ ...n, [c.id]: e.target.value }))}
                      style={{ width: '140px', padding: '0.125rem 0.5rem', fontSize: '0.8125rem' }}
                    />
                  </form>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {adding && (
        <AddCategoryModal
          onClose={() => setAdding(false)}
          onDone={() => {
            refresh();
            setToast({ id: Date.now().toString(), type: 'success', title: t('fin.bud.catAdded'), message: t('fin.bud.catAddedMessage') });
          }}
        />
      )}
    </div>
  );
};
