export class ApiClientError extends Error {
    code;
    status;
    details;
    constructor(status, error) {
        super(error.message);
        this.status = status;
        this.code = error.code;
        this.details = error.details;
    }
}
export function createApiClient(baseUrl = '', options = {}) {
    async function send(method, path, body, retried = false, extra = {}) {
        const headers = { accept: 'application/json', ...extra };
        if (body !== undefined)
            headers['content-type'] = 'application/json';
        const token = options.getAccessToken?.();
        if (token)
            headers.authorization = `Bearer ${token}`;
        const branchId = options.getBranchId?.();
        if (branchId)
            headers['x-branch-id'] = branchId;
        const response = await fetch(`${baseUrl}${path}`, {
            method,
            headers,
            credentials: 'include',
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        if (response.status === 401 && !retried && options.refreshAccessToken && !path.startsWith('/api/v1/auth/')) {
            const fresh = await options.refreshAccessToken();
            if (fresh)
                return send(method, path, body, true, extra);
        }
        const text = await response.text();
        const data = text ? JSON.parse(text) : undefined;
        if (!response.ok) {
            const error = typeof data === 'object' && data !== null && 'error' in data ? data.error : undefined;
            throw new ApiClientError(response.status, error ?? { code: 'HTTP_ERROR', message: `Request failed with ${response.status}` });
        }
        return data;
    }
    return {
        get: (path) => send('GET', path),
        post: (path, body) => send('POST', path, body ?? {}),
        /** POST with extra headers, e.g. { 'Idempotency-Key': uuid } for sales. */
        postWithHeaders: (path, body, headers) => send('POST', path, body, false, headers),
        put: (path, body) => send('PUT', path, body),
        patch: (path, body) => send('PATCH', path, body),
        delete: (path) => send('DELETE', path),
    };
}
//# sourceMappingURL=api-client.js.map