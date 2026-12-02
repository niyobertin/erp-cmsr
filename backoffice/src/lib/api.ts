import { createApiClient } from '@cmsr/shared';

/**
 * Session state for API calls. The access token lives only in memory; the refresh token is an
 * httpOnly cookie the browser sends to /api/v1/auth. The active branch is remembered per browser.
 */
const BRANCH_KEY = 'cmsr.activeBranchId';
let accessToken: string | null = null;
let refreshing: Promise<string | null> | null = null;

export const session = {
  getAccessToken: () => accessToken,
  setAccessToken: (token: string | null) => {
    accessToken = token;
  },
  getBranchId: () => localStorage.getItem(BRANCH_KEY),
  setBranchId: (branchId: string | null) => {
    if (branchId) localStorage.setItem(BRANCH_KEY, branchId);
    else localStorage.removeItem(BRANCH_KEY);
  },
};

const baseUrl = import.meta.env.VITE_API_BASE_URL ?? '';

/** Exchanges the refresh cookie for a new access token. Concurrent callers share one request. */
export function refreshAccessToken(): Promise<string | null> {
  refreshing ??= fetch(`${baseUrl}/api/v1/auth/refresh`, { method: 'POST', credentials: 'include' })
    .then(async (response) => {
      const token = response.ok
        ? ((await response.json()) as { accessToken: string }).accessToken
        : null;
      session.setAccessToken(token);
      return token;
    })
    .catch(() => null)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

export const api = createApiClient(baseUrl, {
  getAccessToken: session.getAccessToken,
  getBranchId: session.getBranchId,
  refreshAccessToken,
});
