export declare const session: {
    getAccessToken: () => string | null;
    setAccessToken: (token: string | null) => void;
    getBranchId: () => string | null;
    setBranchId: (branchId: string | null) => void;
};
/** Exchanges the refresh cookie for a new access token. Concurrent callers share one request. */
export declare function refreshAccessToken(): Promise<string | null>;
export declare const api: {
    get: <T>(path: string) => Promise<T>;
    post: <T>(path: string, body?: unknown) => Promise<T>;
    postWithHeaders: <T>(path: string, body: unknown, headers: Record<string, string>) => Promise<T>;
    put: <T>(path: string, body: unknown) => Promise<T>;
    patch: <T>(path: string, body: unknown) => Promise<T>;
    delete: <T>(path: string) => Promise<T>;
};
