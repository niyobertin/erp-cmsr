import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { ApiClientError, type ApiClient } from '../api-client.js';
import { VSDC_HEALTH, type VsdcHealthDto } from '../vsdcHealth.js';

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
export function useVsdcStatus({
  api,
  getAccessToken,
  enabled,
  branchId,
  socketUrl = '',
  refreshMs = 30_000,
}: UseVsdcStatusOptions): VsdcStatusState {
  const [state, setState] = useState<VsdcStatusState>({ health: null, noDevice: false, loading: true, live: false });

  useEffect(() => {
    if (!enabled || !branchId) {
      setState({ health: null, noDevice: false, loading: false, live: false });
      return;
    }
    let cancelled = false;
    setState((current) => ({ ...current, loading: true }));

    const load = async () => {
      try {
        const health = await api.get<VsdcHealthDto>('/api/v1/vsdc/health');
        if (!cancelled) setState((current) => ({ ...current, health, noDevice: false, loading: false }));
      } catch (error) {
        if (cancelled) return;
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
    socket.on(VSDC_HEALTH.event, (dto: VsdcHealthDto) => {
      if (dto.branchId !== branchId) return;
      setState((current) =>
        current.health && current.health.deviceId !== dto.deviceId ? current : { ...current, health: dto, noDevice: false },
      );
    });

    return () => {
      cancelled = true;
      clearInterval(timer);
      socket.close();
    };
  }, [api, getAccessToken, enabled, branchId, socketUrl, refreshMs]);

  return state;
}
