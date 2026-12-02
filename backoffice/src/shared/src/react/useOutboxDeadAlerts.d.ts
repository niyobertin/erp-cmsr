import { type OutboxDeadEvent } from '../outbox.js';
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
export declare function useOutboxDeadAlerts({ getAccessToken, enabled, onDead, socketUrl }: UseOutboxDeadAlertsOptions): void;
