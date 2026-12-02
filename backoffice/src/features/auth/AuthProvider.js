import { jsx as _jsx } from "react/jsx-runtime";
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AuthContext } from './useAuth.js';
import { PermissionProvider } from '@cmsr/shared/react';
import { api, refreshAccessToken, session } from '../../lib/api.js';
/** Restores the session from the refresh cookie, loads /auth/me and provides permissions to <Can>. */
export function AuthProvider({ children }) {
    const queryClient = useQueryClient();
    const [restoring, setRestoring] = useState(true);
    const [hasToken, setHasToken] = useState(false);
    const [activeBranchId, setActiveBranch] = useState(session.getBranchId());
    useEffect(() => {
        void refreshAccessToken().then((token) => {
            setHasToken(Boolean(token));
            setRestoring(false);
        });
    }, []);
    const me = useQuery({
        queryKey: ['me'],
        queryFn: () => api.get('/api/v1/auth/me'),
        enabled: hasToken,
        retry: false,
    });
    // Keep the selected branch valid for this user: fall back to the token's active branch.
    useEffect(() => {
        const user = me.data;
        if (!user)
            return;
        const stored = session.getBranchId();
        const next = stored && user.branchIds.includes(stored) ? stored : user.activeBranchId || null;
        session.setBranchId(next);
        setActiveBranch(next);
    }, [me.data]);
    const startSession = useCallback((accessToken) => {
        session.setAccessToken(accessToken);
        queryClient.removeQueries();
        setHasToken(true);
    }, [queryClient]);
    const login = useCallback(async (input) => {
        const response = await api.post('/api/v1/auth/login', input);
        if (response.status === 'OK')
            startSession(response.accessToken);
        return response;
    }, [startSession]);
    const verifyEmail = useCallback(async (input) => {
        const response = await api.post('/api/v1/auth/verify-email', input);
        startSession(response.accessToken);
    }, [startSession]);
    const applyAccessToken = useCallback(async (token) => {
        session.setAccessToken(token);
        await queryClient.invalidateQueries({ queryKey: ['me'] });
    }, [queryClient]);
    const logout = useCallback(async () => {
        await api.post('/api/v1/auth/logout').catch(() => undefined);
        session.setAccessToken(null);
        queryClient.clear();
        setHasToken(false);
    }, [queryClient]);
    const setActiveBranchId = useCallback((branchId) => {
        session.setBranchId(branchId);
        setActiveBranch(branchId);
        // Branch-scoped data must be refetched for the new branch.
        void queryClient.invalidateQueries({ predicate: (query) => query.queryKey[0] !== 'me' });
    }, [queryClient]);
    const status = restoring || (hasToken && me.isLoading)
        ? 'loading'
        : hasToken && me.data
            ? 'authenticated'
            : 'anonymous';
    const value = useMemo(() => ({
        status,
        user: me.data ?? null,
        activeBranchId,
        login,
        verifyEmail,
        applyAccessToken,
        logout,
        setActiveBranchId,
    }), [
        status,
        me.data,
        activeBranchId,
        login,
        verifyEmail,
        applyAccessToken,
        logout,
        setActiveBranchId,
    ]);
    return (_jsx(AuthContext.Provider, { value: value, children: _jsx(PermissionProvider, { permissions: me.data?.permissions ?? [], children: children }) }));
}
//# sourceMappingURL=AuthProvider.js.map