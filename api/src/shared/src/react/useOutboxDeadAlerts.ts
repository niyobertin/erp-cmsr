import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { OUTBOX, type OutboxDeadEvent } from '../outbox.js';
import { VSDC_HEALTH } from '../vsdcHealth.js';

export type UseOutboxDeadAlertsOptions = {
  getAccessToken: () => string | null;
  /** Only for managers (settings.manage or reports.all); the server only sends it to them anyway. */
  enabled: boolean;
  onDead: (event: OutboxDeadEvent) => void;
  /** socket.io server origin; '' = same origin. */
  socketUrl?: string;
};

/**
 * Listens for "outbox.dead" (CMSR-31): an RRA message the worker gave up on. The API sends it over
 * socket.io namespace /events to the managers of the row's branch.
 */
export function useOutboxDeadAlerts({ getAccessToken, enabled, onDead, socketUrl = '' }: UseOutboxDeadAlertsOptions): void {
  const handler = useRef(onDead);
  handler.current = onDead;
  useEffect(() => {
    if (!enabled) return;
    const socket = io(`${socketUrl}${VSDC_HEALTH.namespace}`, { auth: (send) => send({ token: getAccessToken() }) });
    socket.on(OUTBOX.deadEvent, (event: OutboxDeadEvent) => handler.current(event));
    return () => {
      socket.close();
    };
  }, [enabled, getAccessToken, socketUrl]);
}
