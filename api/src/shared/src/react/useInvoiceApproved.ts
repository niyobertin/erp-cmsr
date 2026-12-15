import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { INVOICES, type InvoiceApprovedEvent } from '../sales.js';
import { VSDC_HEALTH } from '../vsdcHealth.js';

export type UseInvoiceApprovedOptions = {
  getAccessToken: () => string | null;
  enabled: boolean;
  onApproved: (event: InvoiceApprovedEvent) => void;
  /** socket.io server origin; '' = same origin. */
  socketUrl?: string;
};

/** Listens for "invoice.approved" (a signed sale of one of the user's branches): screens that show sales refresh themselves. */
export function useInvoiceApproved({ getAccessToken, enabled, onApproved, socketUrl = '' }: UseInvoiceApprovedOptions): void {
  const handler = useRef(onApproved);
  handler.current = onApproved;
  useEffect(() => {
    if (!enabled) return;
    const socket = io(`${socketUrl}${VSDC_HEALTH.namespace}`, { auth: (send) => send({ token: getAccessToken() }) });
    socket.on(INVOICES.event, (event: InvoiceApprovedEvent) => handler.current(event));
    return () => {
      socket.close();
    };
  }, [enabled, getAccessToken, socketUrl]);
}
