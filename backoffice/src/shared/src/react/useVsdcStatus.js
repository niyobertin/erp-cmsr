import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { ApiClientError } from '../api-client.js';
import { VSDC_HEALTH } from '../vsdcHealth.js';
/**
 * Live VSDC status for the active branch (CMSR-30): an initial GET /api/v1/vsdc/health, then
 * "vsdc.status" pushes over socket.io (namespace /events), plus a periodic refresh.
 */
export function useVsdcStatus({ api, getAccessToken, enabled, branchId, socketUrl = '', refreshMs = 30_000, }) {
    const [state, setState] = useState({ health: null, noDevice: false, loading: true, live: false });
    useEffect(() => {
        if (!enabled || !branchId) {
            setState({ health: null, noDevice: false, loading: false, live: false });
            return;
        }
        let cancelled = false;
        setState((current) => ({ ...current, loading: true }));
        const load = async () => {
            try {
                const health = await api.get('/api/v1/vsdc/health');
                if (!cancelled)
                    setState((current) => ({ ...current, health, noDevice: false, loading: false }));
            }
            catch (error) {
                if (cancelled)
                    return;
                const noDevice = error instanceof ApiClientError && error.status === 404;
                setState((current) => ({ ...current, health: noDevice ? null : current.health, noDevice, loading: false }));
            }
        };
        void load();
        const timer = setInterval(() => void load(), refreshMs);
        const socket = io(`${socketUrl}${VSDC_HEALTH.namespace}`, {
            auth: (send) => send({ token: getAccessToken() }),
        });
        socket.on('connect', () => {
            setState((current) => ({ ...current, live: true }));
            void load(); // catch up on anything missed while disconnected
        });
        socket.on('disconnect', () => setState((current) => ({ ...current, live: false })));
        socket.on(VSDC_HEALTH.event, (dto) => {
            if (dto.branchId !== branchId)
                return;
            setState((current) => current.health && current.health.deviceId !== dto.deviceId ? current : { ...current, health: dto, noDevice: false });
        });
        return () => {
            cancelled = true;
            clearInterval(timer);
            socket.close();
        };
    }, [api, getAccessToken, enabled, branchId, socketUrl, refreshMs]);
    return state;
}
//# sourceMappingURL=useVsdcStatus.js.map