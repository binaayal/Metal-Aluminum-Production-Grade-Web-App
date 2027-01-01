import React, { useEffect, useRef } from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { AuthProvider } from './context/AuthContext';
import { AppRoutes } from './routes/AppRoutes';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import './index.css';
import { ready, useLocale } from './i18n';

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

// A language change re-renders everything in place (typed input is kept); the screen
// area of the signed-in layout also remounts (DashboardLayout), so nothing stale remains
const LocalizedApp: React.FC = () => {
  const locale = useLocale();
  // Some text comes written by the server (statement lines, error messages): fetch it
  // again in the new language
  const queryClient = useQueryClient();
  const shown = useRef(locale);
  useEffect(() => {
    if (shown.current === locale) return;
    shown.current = locale;
    void queryClient.invalidateQueries();
  }, [locale, queryClient]);
  return (
    <ErrorBoundary where="app" fullPage>
      <AppRoutes />
    </ErrorBoundary>
  );
};

// Render once this browser's language is loaded, so Amharic users never see English flash by
void ready().then(() => ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <LocalizedApp />
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  </React.StrictMode>
));
