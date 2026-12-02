import { type ApiClient } from '../api-client.js';
import { type VsdcHealthDto } from '../vsdcHealth.js';
export type UseVsdcStatusOptions = {
    /** Authenticated API client (sends the token and x-branch-id). */
    api: ApiClient;
    /** Returns the current access token; read on every socket (re)connect so refreshed tokens are used. */
    getAccessToken: () => string | null;
    /** False while signed out: nothing loads. */
    enabled: boolean;
    /** Active branch: the status of its initialized device is shown. */
    branchId: string | null;
    /** socket.io server origin; '' = same origin (the dev servers proxy /socket.io to the API). */
    socketUrl?: string;
    /** Safety-net refresh while connected, so a silent worker still turns BLOCKED (default 30 s). */
    refreshMs?: number;
};
export type VsdcStatusState = {
    health: VsdcHealthDto | null;
    /** The branch has no initialized device (nothing to monitor yet). */
    noDevice: boolean;
    loading: boolean;
    /** The live socket is connected. */
    live: boolean;
};
/**
 * Live VSDC status for the active branch (CMSR-30): an initial GET /api/v1/vsdc/health, then
 * "vsdc.status" pushes over socket.io (namespace /events), plus a periodic refresh.
 */
export declare function useVsdcStatus({ api, getAccessToken, enabled, branchId, socketUrl, refreshMs, }: UseVsdcStatusOptions): VsdcStatusState;
