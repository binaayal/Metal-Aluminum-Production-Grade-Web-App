import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from './context/AuthContext';
import { AppRoutes } from './routes/AppRoutes';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import './index.css';

// P5 Requirement Configuration: Manual Refresh Only
// Disable auto-refetching on window focus, reconnect, or staleness timer.
// staleTime of 30s keeps data fresh enough for mutations to trigger re-fetches
// while preventing unnecessary network traffic.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000, // 30 seconds
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      // Retry a failed read once, but not when the session ended or access is refused
      retry: (count, error) => ![401, 403, 404].includes((error as { statusCode?: number })?.statusCode ?? 0) && count < 1
    }
  }
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <ErrorBoundary where="app" fullPage>
            <AppRoutes />
          </ErrorBoundary>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  </React.StrictMode>
);
