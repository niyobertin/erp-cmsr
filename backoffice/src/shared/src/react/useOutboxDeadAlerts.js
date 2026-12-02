import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { OUTBOX } from '../outbox.js';
import { VSDC_HEALTH } from '../vsdcHealth.js';
/**
 * Listens for "outbox.dead" (CMSR-31): an RRA message the worker gave up on. The API sends it over
 * socket.io namespace /events to the managers of the row's branch.
 */
export function useOutboxDeadAlerts({ getAccessToken, enabled, onDead, socketUrl = '' }) {
    const handler = useRef(onDead);
    handler.current = onDead;
    useEffect(() => {
        if (!enabled)
            return;
        const socket = io(`${socketUrl}${VSDC_HEALTH.namespace}`, { auth: (send) => send({ token: getAccessToken() }) });
        socket.on(OUTBOX.deadEvent, (event) => handler.current(event));
        return () => {
            socket.close();
        };
    }, [enabled, getAccessToken, socketUrl]);
}
//# sourceMappingURL=useOutboxDeadAlerts.js.map