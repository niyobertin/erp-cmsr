export type ApiError = {
    code: string;
    message: string;
    details?: unknown;
};
export declare class ApiClientError extends Error {
    readonly code: string;
    readonly status: number;
    readonly details?: unknown;
    constructor(status: number, error: ApiError);
}
export type ApiClientOptions = {
    /** Current access token, sent as a Bearer token. */
    getAccessToken?: () => string | null;
    /** Active branch, sent as the x-branch-id header (branch scope). */
    getBranchId?: () => string | null;
    /** Called once on a 401; return a fresh access token to retry the request, or null to give up. */
    refreshAccessToken?: () => Promise<string | null>;
};
export declare function createApiClient(baseUrl?: string, options?: ApiClientOptions): {
    get: <T>(path: string) => Promise<T>;
    post: <T>(path: string, body?: unknown) => Promise<T>;
    /** POST with extra headers, e.g. { 'Idempotency-Key': uuid } for sales. */
    postWithHeaders: <T>(path: string, body: unknown, headers: Record<string, string>) => Promise<T>;
    put: <T>(path: string, body: unknown) => Promise<T>;
    patch: <T>(path: string, body: unknown) => Promise<T>;
    delete: <T>(path: string) => Promise<T>;
};
export type ApiClient = ReturnType<typeof createApiClient>;
