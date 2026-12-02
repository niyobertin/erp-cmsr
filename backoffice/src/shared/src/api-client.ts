export type ApiError = { code: string; message: string; details?: unknown };

export class ApiClientError extends Error {
  public readonly code: string;
  public readonly status: number;
  public readonly details?: unknown;
  public constructor(status: number, error: ApiError) {
    super(error.message);
    this.status = status;
    this.code = error.code;
    this.details = error.details;
  }
}

export type ApiClientOptions = {
  /** Current access token, sent as a Bearer token. */
  getAccessToken?: () => string | null;
  /** Active branch, sent as the x-branch-id header (branch scope). */
  getBranchId?: () => string | null;
  /** Called once on a 401; return a fresh access token to retry the request, or null to give up. */
  refreshAccessToken?: () => Promise<string | null>;
};

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export function createApiClient(baseUrl = '', options: ApiClientOptions = {}) {
  async function send<T>(method: Method, path: string, body?: unknown, retried = false, extra: Record<string, string> = {}): Promise<T> {
    const headers: Record<string, string> = { accept: 'application/json', ...extra };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const token = options.getAccessToken?.();
    if (token) headers.authorization = `Bearer ${token}`;
    const branchId = options.getBranchId?.();
    if (branchId) headers['x-branch-id'] = branchId;

    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      credentials: 'include',
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    if (response.status === 401 && !retried && options.refreshAccessToken && !path.startsWith('/api/v1/auth/')) {
      const fresh = await options.refreshAccessToken();
      if (fresh) return send<T>(method, path, body, true, extra);
    }

    const text = await response.text();
    const data: unknown = text ? JSON.parse(text) : undefined;
    if (!response.ok) {
      const error =
        typeof data === 'object' && data !== null && 'error' in data ? (data as { error?: ApiError }).error : undefined;
      throw new ApiClientError(
        response.status,
        error ?? { code: 'HTTP_ERROR', message: `Request failed with ${response.status}` },
      );
    }
    return data as T;
  }

  return {
    get: <T>(path: string) => send<T>('GET', path),
    post: <T>(path: string, body?: unknown) => send<T>('POST', path, body ?? {}),
    /** POST with extra headers, e.g. { 'Idempotency-Key': uuid } for sales. */
    postWithHeaders: <T>(path: string, body: unknown, headers: Record<string, string>) => send<T>('POST', path, body, false, headers),
    put: <T>(path: string, body: unknown) => send<T>('PUT', path, body),
    patch: <T>(path: string, body: unknown) => send<T>('PATCH', path, body),
    delete: <T>(path: string) => send<T>('DELETE', path),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
