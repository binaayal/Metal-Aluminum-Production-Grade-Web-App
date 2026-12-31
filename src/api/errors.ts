// Browser errors are sent to the server log (POST /api/client-errors), so a crash a user
// sees can be found and fixed. Best effort: reporting never throws.
export function reportClientError(error: unknown, context: { where: string; componentStack?: string }) {
  try {
    const e = error instanceof Error ? error : new Error(String(error));
    const body = JSON.stringify({
      message: e.message.slice(0, 500),
      stack: e.stack?.slice(0, 4000),
      componentStack: context.componentStack?.slice(0, 4000),
      where: context.where,
      url: window.location.pathname,
      userAgent: navigator.userAgent.slice(0, 300)
    });
    void fetch('/api/client-errors', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
  } catch {
    // never let reporting break the page further
  }
}

/** A lazy screen's file is gone: a new version was deployed while this tab was open. */
export const isStaleChunkError = (error: unknown) =>
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError/i.test(String((error as Error)?.message ?? error));
