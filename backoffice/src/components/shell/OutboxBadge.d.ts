/**
 * Sidebar count of RRA messages not yet sent (pending + failed + dead), red when any is DEAD.
 * Also turns "outbox.dead" socket events into a toast for managers (CMSR-31).
 */
export declare function OutboxBadge({ collapsed }: {
    collapsed: boolean;
}): import("react").JSX.Element | null;
