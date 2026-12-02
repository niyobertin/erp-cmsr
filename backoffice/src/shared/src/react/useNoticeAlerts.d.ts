import { type NoticeNewEvent } from '../notices.js';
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
export declare function useNoticeAlerts({ getAccessToken, enabled, onNotice, socketUrl }: UseNoticeAlertsOptions): void;
