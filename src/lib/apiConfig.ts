/**
 * CANTO Health Flow — Unified API Configuration
 *
 * Supports VITE_API_BASE_URL for remote deployments (e.g., Vercel pointing to Catalyst AppSail)
 * while defaulting to empty string '' in local development to preserve Vite's proxy (/api -> :8000).
 */
export const API_BASE_URL = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL)
  ? (import.meta.env.VITE_API_BASE_URL as string).replace(/\/+$/, '')
  : '';

/**
 * Resolves an API path against the configured API_BASE_URL.
 * If VITE_API_BASE_URL is not set (development), returns the relative path for Vite proxying.
 * In production (e.g. Vercel), prefixes with VITE_API_BASE_URL.
 */
export function apiUrl(path: string): string {
  const trimmed = (path || '').trim();
  if (!trimmed) return '';
  if (/^(https?:|data:|blob:)/i.test(trimmed)) {
    return trimmed;
  }
  let normalizedPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  if (!normalizedPath.startsWith('/api/') && normalizedPath !== '/api') {
    normalizedPath = `/api${normalizedPath}`;
  }
  return `${API_BASE_URL}${normalizedPath}`;
}

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/**
 * Parses an error payload from a failed backend Response, surfacing the backend's
 * `detail` message (including HTTP 503 CATALYST_UNAVAILABLE) without fabricating data.
 */
export async function extractApiError(
  response: Response,
  fallbackMessage: string
): Promise<ApiError> {
  let detail = '';
  let code: string | undefined;

  try {
    const body = await response.json();
    if (body && typeof body === 'object') {
      if (typeof body.detail === 'string' && body.detail.trim()) {
        detail = body.detail.trim();
      } else if (typeof body.message === 'string' && body.message.trim()) {
        detail = body.message.trim();
      }
      if (typeof body.code === 'string') {
        code = body.code;
      }
    }
  } catch {
    // Response was not JSON; fall back below
  }

  if (!detail) {
    if (response.status === 503) {
      detail = 'Service temporarily unavailable. Please try again shortly.';
    } else {
      detail = fallbackMessage;
    }
  }

  return new ApiError(detail, response.status, code);
}
