import React, { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { LoginPage } from '../features/auth/LoginPage';
import { RequireAuth } from '../features/auth/RequireAuth';
import { t } from '../i18n';

// Each screen is its own chunk, loaded when first opened (smaller first download)
const HomeSummaryView = lazy(() => import('../features/dashboard/HomeSummaryView').then((m) => ({ default: m.HomeSummaryView })));
const JobList = lazy(() => import('../features/production/JobList').then((m) => ({ default: m.JobList })));
const JobDetail = lazy(() => import('../features/production/JobDetail').then((m) => ({ default: m.JobDetail })));
const ItemList = lazy(() => import('../features/inventory/ItemList').then((m) => ({ default: m.ItemList })));
const ItemDetail = lazy(() => import('../features/inventory/ItemDetail').then((m) => ({ default: m.ItemDetail })));
const OrderList = lazy(() => import('../features/orders/OrderList').then((m) => ({ default: m.OrderList })));
const OrderDetail = lazy(() => import('../features/orders/OrderDetail').then((m) => ({ default: m.OrderDetail })));
const QuoteList = lazy(() => import('../features/quotes/QuoteList').then((m) => ({ default: m.QuoteList })));
const QuoteDetail = lazy(() => import('../features/quotes/QuoteDetail').then((m) => ({ default: m.QuoteDetail })));
const PurchaseOrderList = lazy(() => import('../features/purchasing/PurchaseOrderList').then((m) => ({ default: m.PurchaseOrderList })));
const RecipesPage = lazy(() => import('../features/recipes/RecipesPage').then((m) => ({ default: m.RecipesPage })));
const RecipeDetail = lazy(() => import('../features/recipes/RecipeDetail').then((m) => ({ default: m.RecipeDetail })));
const PurchaseOrderDetail = lazy(() => import('../features/purchasing/PurchaseOrderDetail').then((m) => ({ default: m.PurchaseOrderDetail })));
const ReportsPage = lazy(() => import('../features/reports/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const UserManagement = lazy(() => import('../features/admin/UserManagement').then((m) => ({ default: m.UserManagement })));
const AccountsPage = lazy(() => import('../features/finance/AccountsPage').then((m) => ({ default: m.AccountsPage })));
const AccountStatementPage = lazy(() => import('../features/finance/AccountStatementPage').then((m) => ({ default: m.AccountStatementPage })));
const MoneyInPage = lazy(() => import('../features/finance/MoneyInPage').then((m) => ({ default: m.MoneyInPage })));
const MoneyOutPage = lazy(() => import('../features/finance/MoneyOutPage').then((m) => ({ default: m.MoneyOutPage })));
const ApprovalsPage = lazy(() => import('../features/finance/ApprovalsPage').then((m) => ({ default: m.ApprovalsPage })));
const BudgetsPage = lazy(() => import('../features/finance/BudgetsPage').then((m) => ({ default: m.BudgetsPage })));
const BillsPage = lazy(() => import('../features/finance/BillsPage').then((m) => ({ default: m.BillsPage })));
const OwedPage = lazy(() => import('../features/finance/OwedPage').then((m) => ({ default: m.OwedPage })));
const PayrollPage = lazy(() => import('../features/finance/PayrollPage').then((m) => ({ default: m.PayrollPage })));
const SettlementPage = lazy(() => import('../features/finance/SettlementPage').then((m) => ({ default: m.SettlementPage })));
const FinanceReportsPage = lazy(() => import('../features/finance/FinanceReportsPage').then((m) => ({ default: m.FinanceReportsPage })));

const PageLoading: React.FC = () => <div className="empty-state">{t('common.loading')}</div>;

export const AppRoutes: React.FC = () => {
  return (
    <Suspense fallback={<PageLoading />}>
    <Routes>
      <Route path="/login" element={<LoginPage />} />

      <Route
        path="/"
        element={
          <RequireAuth>
            <DashboardLayout />
          </RequireAuth>
        }
      >
        <Route index element={<HomeSummaryView />} />
        <Route path="production" element={<JobList />} />
        <Route path="production/:jobId" element={<JobDetail />} />
        <Route path="inventory" element={<ItemList />} />
        <Route path="inventory/:itemId" element={<ItemDetail />} />
        <Route path="orders" element={<OrderList />} />
        <Route path="orders/:orderId" element={<OrderDetail />} />
        <Route path="quotes" element={<QuoteList />} />
        <Route path="quotes/:quoteId" element={<QuoteDetail />} />
        <Route path="recipes" element={<RecipesPage />} />
        <Route path="recipes/:productId" element={<RecipeDetail />} />
        <Route path="purchasing" element={<PurchaseOrderList />} />
        <Route path="purchasing/:orderId" element={<PurchaseOrderDetail />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route
          path="finance/accounts"
          element={
            <RequireAuth permission="viewFinance">
              <AccountsPage />
            </RequireAuth>
          }
        />
        <Route
          path="finance/accounts/:accountId/statement"
          element={
            <RequireAuth permission="viewFinance">
              <AccountStatementPage />
            </RequireAuth>
          }
        />
        <Route
          path="finance/income"
          element={
            <RequireAuth permission="viewFinance">
              <MoneyInPage />
            </RequireAuth>
          }
        />
        <Route
          path="finance/expenses"
          element={
            <RequireAuth permission="addExpense">
              <MoneyOutPage />
            </RequireAuth>
          }
        />
        <Route
          path="finance/budgets"
          element={
            <RequireAuth permission="viewFinance">
              <BudgetsPage />
            </RequireAuth>
          }
        />
        <Route
          path="finance/bills"
          element={
            <RequireAuth permission="viewFinance">
              <BillsPage />
            </RequireAuth>
          }
        />
        <Route
          path="finance/owed"
          element={
            <RequireAuth permission="viewFinance">
              <OwedPage />
            </RequireAuth>
          }
        />
        <Route
          path="finance/payroll"
          element={
            <RequireAuth permission="viewFinance">
              <PayrollPage />
            </RequireAuth>
          }
        />
        <Route
          path="finance/settlement"
          element={
            <RequireAuth permission="viewFinance">
              <SettlementPage />
            </RequireAuth>
          }
        />
        <Route
          path="finance/reports"
          element={
            <RequireAuth permission="viewFinance">
              <FinanceReportsPage />
            </RequireAuth>
          }
        />
        <Route
          path="finance/approvals"
          element={
            <RequireAuth permission="approveFinance">
              <ApprovalsPage />
            </RequireAuth>
          }
        />

        <Route
          path="admin/users"
          element={
            <RequireAuth requireOwner>
              <UserManagement />
            </RequireAuth>
          }
        />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </Suspense>
  );
};
