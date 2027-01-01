import { getLocale, t } from '../i18n';
// Real API Client — replaces mock wrapper with actual HTTP fetch calls.
// Uses credentials: 'include' for session cookie per full-stack-design §1.5.

export interface ApiError {
  code: string;
  message: string;
  fields?: Record<string, string>;
}

export class ApiRequestError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly fields?: Record<string, string>;

  constructor(error: ApiError, statusCode: number) {
    super(error.message);
    this.name = 'ApiRequestError';
    this.code = error.code;
    this.statusCode = statusCode;
    this.fields = error.fields;
  }
}

/** Fired when the server says the session is gone (expired, signed out elsewhere). */
export const SESSION_ENDED_EVENT = 'auth:session-ended';

async function handleResponse<T>(response: Response): Promise<T> {
  if (response.status === 204) {
    return undefined as T;
  }

  const data = await response.json().catch(() => null);

  // A 401 anywhere except signing in or checking who you are means the session ended
  if (response.status === 401 && !/\/api\/auth\/(login|me)$/.test(new URL(response.url, window.location.origin).pathname)) {
    window.dispatchEvent(new CustomEvent(SESSION_ENDED_EVENT, { detail: data?.error?.code }));
  }

  if (!response.ok) {
    if (data?.error) {
      // Unexpected server errors carry a reference that leads to the server log entry
      const ref = response.status >= 500 && data.error.requestId ? ` (${t('common.reference')}: ${String(data.error.requestId).slice(0, 8)})` : '';
      throw new ApiRequestError({ ...data.error, message: `${data.error.message}${ref}` }, response.status);
    }
    throw new ApiRequestError(
      { code: 'UNKNOWN_ERROR', message: t('common.requestFailed', { status: response.status }) },
      response.status
    );
  }

  return data as T;
}

/** Every request says which language to answer in (error messages, statement lines, CSV). */
export const localeHeader = (): Record<string, string> => ({ 'X-Locale': getLocale() });

export const PAGE_SIZE = 50;

// Translate a 0-based page number into the backend's limit/offset query params
export function pageParams(page?: number): { limit?: string; offset?: string } {
  if (page === undefined) return {};
  return { limit: String(PAGE_SIZE), offset: String(page * PAGE_SIZE) };
}

export async function apiGet<T>(path: string, params?: Record<string, string | undefined>): Promise<T> {
  const url = new URL(path, window.location.origin);
  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== '') {
        url.searchParams.set(key, value);
      }
    });
  }

  const response = await fetch(url.toString(), {
    method: 'GET',
    credentials: 'include',
    headers: { 'Accept': 'application/json', ...localeHeader() },
  });

  return handleResponse<T>(response);
}

export async function apiPost<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    credentials: 'include',
    // Only declare a JSON body when there is one: the server rejects an empty body
    // labelled application/json (this broke logout, which posts nothing)
    headers: body === undefined
      ? { 'Accept': 'application/json', ...localeHeader() }
      : { 'Content-Type': 'application/json', 'Accept': 'application/json', ...localeHeader() },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  return handleResponse<T>(response);
}

export async function apiPatch<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, {
    method: 'PATCH',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      ...localeHeader(),
    },
    body: JSON.stringify(body),
  });

  return handleResponse<T>(response);
}

export async function apiPut<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', ...localeHeader() },
    body: JSON.stringify(body),
  });
  return handleResponse<T>(response);
}
