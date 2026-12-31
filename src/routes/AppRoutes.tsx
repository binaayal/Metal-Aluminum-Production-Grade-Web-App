import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { LoginPage } from '../features/auth/LoginPage';
import { RequireAuth } from '../features/auth/RequireAuth';
import { HomeSummaryView } from '../features/dashboard/HomeSummaryView';
import { JobList } from '../features/production/JobList';
import { JobDetail } from '../features/production/JobDetail';
import { ItemList } from '../features/inventory/ItemList';
import { ItemDetail } from '../features/inventory/ItemDetail';
import { OrderList } from '../features/orders/OrderList';
import { OrderDetail } from '../features/orders/OrderDetail';
import { QuoteList } from '../features/quotes/QuoteList';
import { QuoteDetail } from '../features/quotes/QuoteDetail';
import { PurchaseOrderList } from '../features/purchasing/PurchaseOrderList';
import { RecipesPage } from '../features/recipes/RecipesPage';
import { RecipeDetail } from '../features/recipes/RecipeDetail';
import { PurchaseOrderDetail } from '../features/purchasing/PurchaseOrderDetail';
import { ReportsPage } from '../features/reports/ReportsPage';
import { UserManagement } from '../features/admin/UserManagement';
import { AccountsPage } from '../features/finance/AccountsPage';
import { AccountStatementPage } from '../features/finance/AccountStatementPage';
import { MoneyInPage } from '../features/finance/MoneyInPage';
import { MoneyOutPage } from '../features/finance/MoneyOutPage';
import { ApprovalsPage } from '../features/finance/ApprovalsPage';
import { BudgetsPage } from '../features/finance/BudgetsPage';
import { BillsPage } from '../features/finance/BillsPage';
import { OwedPage } from '../features/finance/OwedPage';
import { FinanceReportsPage } from '../features/finance/FinanceReportsPage';

export const AppRoutes: React.FC = () => {
  return (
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
  );
};
