import React, { Suspense, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDownCircle, ArrowUpCircle, BarChart3, Boxes, CalendarCheck, ClipboardCheck, Factory, FileSpreadsheet, FileText, Hammer, KeyRound, LayoutDashboard, ListChecks, LogOut, Menu, PackagePlus, PiggyBank, RefreshCw, Scale, ShieldAlert, ShoppingBag, Truck, Users, Wallet, X } from 'lucide-react';
import { ErrorBoundary } from '../components/common/ErrorBoundary';
import { ChangePasswordModal } from '../features/auth/ChangePasswordModal';
import { LanguageSwitcher } from '../components/common/LanguageSwitcher';
import { useAuth } from '../context/AuthContext';
import type { Role } from '../types/domain';

const ROLE_HINTS = labelMap<Role>({
  owner: 'shell.roleHint.owner',
  finance: 'shell.roleHint.finance',
  staff: 'shell.roleHint.staff',
  viewer: 'shell.roleHint.viewer'
});
import { RoleBadge } from '../components/common/Badge';
import { Toast, ToastMessage } from '../components/common/Toast';
import { labelMap, t, useLocale } from '../i18n';
import { ROLE_NAMES } from '../i18n/labels';

export const DashboardLayout: React.FC = () => {
  const { user, isOwner, can, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [changingPassword, setChangingPassword] = useState(false);

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    // P5 Manual Refresh implementation: invalidate all active query caches
    await queryClient.invalidateQueries();
    setTimeout(() => {
      setIsRefreshing(false);
      setToast({
        id: Date.now().toString(),
        type: 'info',
        title: t('shell.refreshed.title'),
        message: t('shell.refreshed.message')
      });
    }, 300);
  };

  // Close the phone drawer whenever the route changes
  const location = useLocation();
  const locale = useLocale(); // a language change remounts the screen area
  useEffect(() => setMenuOpen(false), [location.pathname]);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div style={{ display: 'flex', minHeight: '100vh', flexDirection: 'column' }}>
      {/* Top Header */}
      <header
        className="app-header"
        style={{
          height: '64px',
          backgroundColor: 'rgba(15, 23, 42, 0.9)',
          backdropFilter: 'blur(12px)',
          borderBottom: '1px solid var(--border-color)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 1.5rem',
          position: 'sticky',
          top: 0,
          zIndex: 50
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
          <button
            className="btn btn-ghost menu-toggle"
            aria-label={menuOpen ? t('shell.closeMenu') : t('shell.openMenu')}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
            style={{ padding: '0.375rem' }}
          >
            {menuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
          <div
            className="brand-logo"
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '8px',
              background: 'linear-gradient(135deg, #38bdf8, #3b82f6)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#0f172a'
            }}
          >
            <Factory size={22} fontWeight="bold" />
          </div>
          <div className="brand-text">
            <div style={{ fontWeight: 700, fontSize: '1rem', letterSpacing: '-0.01em', color: 'var(--text-main)' }}>
              {t('shell.brand')}
            </div>
            <div className="hide-on-phone" style={{ fontSize: '0.6875rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              {t('shell.tagline')}
            </div>
          </div>
        </div>

        {/* Center/Right Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          {/* P5 Compliance Manual Refresh Button */}
          <button
            onClick={handleManualRefresh}
            disabled={isRefreshing}
            className="btn btn-secondary"
            title={t('shell.refreshHint')}
            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8125rem' }}
          >
            <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} />
            <span className="hide-on-phone">{isRefreshing ? t('shell.refreshing') : t('shell.refresh')}</span>
          </button>



          <LanguageSwitcher compact />

          {/* User Profile */}
          <div className="user-block" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', borderLeft: '1px solid var(--border-color)', paddingLeft: '1rem' }}>
            <div className="hide-on-phone" style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-main)' }}>{user?.name || t('shell.userFallback')}</div>
              <RoleBadge role={user?.role || 'viewer'} />
            </div>
            <button onClick={() => setChangingPassword(true)} className="btn btn-ghost" title={t('shell.changePassword')} aria-label={t('shell.changePassword')} style={{ padding: '0.5rem' }}>
              <KeyRound size={18} />
            </button>
            <button onClick={handleLogout} className="btn btn-ghost" title={t('shell.logout')} aria-label={t('shell.logout')} style={{ padding: '0.5rem' }}>
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Body Layout with Sidebar */}
      <div style={{ display: 'flex', flex: 1 }}>
        {/* Sidebar */}
        {/* On phones the sidebar is a drawer; the backdrop closes it */}
        {menuOpen && <div className="sidebar-backdrop" onClick={() => setMenuOpen(false)} />}
        <aside className={`sidebar ${menuOpen ? 'open' : ''}`} aria-label={t('shell.mainNav')}>
          <div style={{ padding: '0 0.75rem 0.5rem 0.75rem', fontSize: '0.6875rem', fontWeight: 700, color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            {t('shell.section.modules')}
          </div>

          <NavLink
            to="/"
            end
            className={({ isActive }) => `btn ${isActive ? 'btn-primary' : 'btn-ghost'}`}
            style={{ justifyContent: 'flex-start', padding: '0.625rem 0.875rem' }}
          >
            <LayoutDashboard size={18} />
            <span>{t('nav.home')}</span>
          </NavLink>

          <NavLink
            to="/production"
            className={({ isActive }) => `btn ${isActive ? 'btn-primary' : 'btn-ghost'}`}
            style={{ justifyContent: 'flex-start', padding: '0.625rem 0.875rem' }}
          >
            <Hammer size={18} />
            <span>{t('nav.production')}</span>
          </NavLink>

          <NavLink
            to="/recipes"
            className={({ isActive }) => `btn ${isActive ? 'btn-primary' : 'btn-ghost'}`}
            style={{ justifyContent: 'flex-start', padding: '0.625rem 0.875rem' }}
          >
            <ListChecks size={18} />
            <span>{t('nav.recipes')}</span>
          </NavLink>

          <NavLink
            to="/inventory"
            className={({ isActive }) => `btn ${isActive ? 'btn-primary' : 'btn-ghost'}`}
            style={{ justifyContent: 'flex-start', padding: '0.625rem 0.875rem' }}
          >
            <Boxes size={18} />
            <span>{t('nav.inventory')}</span>
          </NavLink>

          <NavLink
            to="/orders"
            className={({ isActive }) => `btn ${isActive ? 'btn-primary' : 'btn-ghost'}`}
            style={{ justifyContent: 'flex-start', padding: '0.625rem 0.875rem' }}
          >
            <ShoppingBag size={18} />
            <span>{t('nav.orders')}</span>
          </NavLink>

          <NavLink
            to="/quotes"
            className={({ isActive }) => `btn ${isActive ? 'btn-primary' : 'btn-ghost'}`}
            style={{ justifyContent: 'flex-start', padding: '0.625rem 0.875rem' }}
          >
            <FileText size={18} />
            <span>{t('nav.quotes')}</span>
          </NavLink>

          <NavLink
            to="/purchasing"
            className={({ isActive }) => `btn ${isActive ? 'btn-primary' : 'btn-ghost'}`}
            style={{ justifyContent: 'flex-start', padding: '0.625rem 0.875rem' }}
          >
            <PackagePlus size={18} />
            <span>{t('nav.purchasing')}</span>
          </NavLink>

          <NavLink
            to="/reports"
            className={({ isActive }) => `btn ${isActive ? 'btn-primary' : 'btn-ghost'}`}
            style={{ justifyContent: 'flex-start', padding: '0.625rem 0.875rem' }}
          >
            <BarChart3 size={18} />
            <span>{t('nav.reports')}</span>
          </NavLink>

          {can('addExpense') && (
            <>
              <div style={{ padding: '1rem 0.75rem 0.5rem 0.75rem', fontSize: '0.6875rem', fontWeight: 700, color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                {t('shell.section.finance')}
              </div>
              {can('viewFinance') && (
                <NavLink
                  to="/finance/income"
                  className={({ isActive }) => `btn ${isActive ? 'btn-primary' : 'btn-ghost'}`}
                  style={{ justifyContent: 'flex-start', padding: '0.625rem 0.875rem' }}
                >
                  <ArrowDownCircle size={18} />
                  <span>{t('nav.moneyIn')}</span>
                </NavLink>
              )}
              <NavLink
                to="/finance/expenses"
                className={({ isActive }) => `btn ${isActive ? 'btn-primary' : 'btn-ghost'}`}
                style={{ justifyContent: 'flex-start', padding: '0.625rem 0.875rem' }}
              >
                <ArrowUpCircle size={18} />
                <span>{user?.role === 'staff' ? t('nav.myExpenses') : t('nav.moneyOut')}</span>
              </NavLink>
              {can('approveFinance') && (
                <NavLink
                  to="/finance/approvals"
                  className={({ isActive }) => `btn ${isActive ? 'btn-primary' : 'btn-ghost'}`}
                  style={{ justifyContent: 'flex-start', padding: '0.625rem 0.875rem' }}
                >
                  <ClipboardCheck size={18} />
                  <span>{t('nav.approvals')}</span>
                </NavLink>
              )}
              {can('viewFinance') && (
                <>
                <NavLink
                  to="/finance/settlement"
                  className={({ isActive }) => `btn ${isActive ? 'btn-primary' : 'btn-ghost'}`}
                  style={{ justifyContent: 'flex-start', padding: '0.625rem 0.875rem' }}
                >
                  <CalendarCheck size={18} />
                  <span>{t('nav.settlement')}</span>
                </NavLink>
                <NavLink
                  to="/finance/payroll"
                  className={({ isActive }) => `btn ${isActive ? 'btn-primary' : 'btn-ghost'}`}
                  style={{ justifyContent: 'flex-start', padding: '0.625rem 0.875rem' }}
                >
                  <Users size={18} />
                  <span>{t('nav.payroll')}</span>
                </NavLink>
                <NavLink
                  to="/finance/bills"
                  className={({ isActive }) => `btn ${isActive ? 'btn-primary' : 'btn-ghost'}`}
                  style={{ justifyContent: 'flex-start', padding: '0.625rem 0.875rem' }}
                >
                  <Truck size={18} />
                  <span>{t('nav.bills')}</span>
                </NavLink>
                <NavLink
                  to="/finance/owed"
                  className={({ isActive }) => `btn ${isActive ? 'btn-primary' : 'btn-ghost'}`}
                  style={{ justifyContent: 'flex-start', padding: '0.625rem 0.875rem' }}
                >
                  <Scale size={18} />
                  <span>{t('nav.owed')}</span>
                </NavLink>
                <NavLink
                  to="/finance/reports"
                  className={({ isActive }) => `btn ${isActive ? 'btn-primary' : 'btn-ghost'}`}
                  style={{ justifyContent: 'flex-start', padding: '0.625rem 0.875rem' }}
                >
                  <FileSpreadsheet size={18} />
                  <span>{t('nav.financeReports')}</span>
                </NavLink>
                <NavLink
                  to="/finance/budgets"
                  className={({ isActive }) => `btn ${isActive ? 'btn-primary' : 'btn-ghost'}`}
                  style={{ justifyContent: 'flex-start', padding: '0.625rem 0.875rem' }}
                >
                  <PiggyBank size={18} />
                  <span>{t('nav.budgets')}</span>
                </NavLink>
                </>
              )}
              {can('viewFinance') && (
                <NavLink
                  to="/finance/accounts"
                  className={({ isActive }) => `btn ${isActive ? 'btn-primary' : 'btn-ghost'}`}
                  style={{ justifyContent: 'flex-start', padding: '0.625rem 0.875rem' }}
                >
                  <Wallet size={18} />
                  <span>{t('nav.accounts')}</span>
                </NavLink>
              )}
            </>
          )}

          {isOwner && (
            <>
              <div style={{ padding: '1rem 0.75rem 0.5rem 0.75rem', fontSize: '0.6875rem', fontWeight: 700, color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                {t('shell.section.admin')}
              </div>
              <NavLink
                to="/admin/users"
                className={({ isActive }) => `btn ${isActive ? 'btn-primary' : 'btn-ghost'}`}
                style={{ justifyContent: 'flex-start', padding: '0.625rem 0.875rem' }}
              >
                <Users size={18} />
                <span>{t('nav.users')}</span>
              </NavLink>
            </>
          )}

          <div style={{ marginTop: 'auto', padding: '1rem 0.75rem', borderTop: '1px solid var(--border-color)', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', color: isOwner ? '#fbbf24' : '#94a3b8', fontWeight: 600 }}>
              <ShieldAlert size={14} />
              {user ? t('shell.roleMode', { role: ROLE_NAMES[user.role] }) : ''}
            </div>
            <div style={{ marginTop: '0.25rem', fontSize: '0.6875rem', color: 'var(--text-dim)' }}>
              {user ? ROLE_HINTS[user.role] : ''}
            </div>
          </div>
        </aside>

        {/* Content Area */}
        <main className="app-main">
          {/* Screens load on first visit; the frame stays put meanwhile */}
          {/* A crash in one screen keeps the menu working; moving to another screen clears it */}
          <ErrorBoundary where="screen" key={`${locale}:${location.pathname}`}>
            <Suspense fallback={<div className="empty-state">{t('common.loading')}</div>}>
              <Outlet context={{ setToast }} />
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      <Toast toast={toast} onClose={() => setToast(null)} />
      {changingPassword && (
        <ChangePasswordModal
          onClose={() => setChangingPassword(false)}
          onDone={() => setToast({ id: Date.now().toString(), type: 'success', title: t('shell.passwordChanged.title'), message: t('shell.passwordChanged.message') })}
        />
      )}
    </div>
  );
};
