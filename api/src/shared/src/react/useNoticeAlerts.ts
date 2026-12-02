import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { NOTICES, type NoticeNewEvent } from '../notices.js';
import { VSDC_HEALTH } from '../vsdcHealth.js';

export type UseNoticeAlertsOptions = {
  getAccessToken: () => string | null;
  enabled: boolean;
  onNotice: (event: NoticeNewEvent) => void;
  /** socket.io server origin; '' = same origin. */
  socketUrl?: string;
};

/**
 * Listens for "notice.new" (CMSR-27): a new RRA notice for the user's company. The API relays it over
 * socket.io namespace /events to the company room. Clients also poll the unread count every
 * NOTICES.pollMs in case the socket is down.
 */
export function useNoticeAlerts({ getAccessToken, enabled, onNotice, socketUrl = '' }: UseNoticeAlertsOptions): void {
  const handler = useRef(onNotice);
  handler.current = onNotice;
  useEffect(() => {
    if (!enabled) return;
    const socket = io(`${socketUrl}${VSDC_HEALTH.namespace}`, { auth: (send) => send({ token: getAccessToken() }) });
    socket.on(NOTICES.event, (event: NoticeNewEvent) => handler.current(event));
    return () => {
      socket.close();
    };
  }, [enabled, getAccessToken, socketUrl]);
}
