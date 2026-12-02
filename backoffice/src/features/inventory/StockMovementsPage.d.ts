/** Inventory > Stock movements (CMSR-43): the ledger with filters, RRA status and a detail drawer. */
export declare function StockMovementsPage(): import("react").JSX.Element;
/** Detail of one movement: header, lines with the balance after each, and its RRA messages in order. */
export declare function MovementDrawer({ id, onClose }: {
    id: string | null;
    onClose: () => void;
}): import("react").JSX.Element;
