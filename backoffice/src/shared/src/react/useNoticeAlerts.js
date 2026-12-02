import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { NOTICES } from '../notices.js';
import { VSDC_HEALTH } from '../vsdcHealth.js';
/**
 * Listens for "notice.new" (CMSR-27): a new RRA notice for the user's company. The API relays it over
 * socket.io namespace /events to the company room. Clients also poll the unread count every
 * NOTICES.pollMs in case the socket is down.
 */
export function useNoticeAlerts({ getAccessToken, enabled, onNotice, socketUrl = '' }) {
    const handler = useRef(onNotice);
    handler.current = onNotice;
    useEffect(() => {
        if (!enabled)
            return;
        const socket = io(`${socketUrl}${VSDC_HEALTH.namespace}`, { auth: (send) => send({ token: getAccessToken() }) });
        socket.on(NOTICES.event, (event) => handler.current(event));
        return () => {
            socket.close();
        };
    }, [enabled, getAccessToken, socketUrl]);
}
//# sourceMappingURL=useNoticeAlerts.js.map