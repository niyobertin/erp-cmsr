import { type ReactNode } from 'react';
import type { ItemDto, StockSyncStatus } from '@cmsr/shared';
export declare function SyncBadge({ status, error }: {
    status: StockSyncStatus;
    error?: string | null;
}): import("react").JSX.Element;
export declare function IconAction({ label, onClick, disabled, children }: {
    label: string;
    onClick: () => void;
    disabled?: boolean;
    children: ReactNode;
}): import("react").JSX.Element;
export declare function Pager({ page, pageSize, total, onPage }: {
    page: number;
    pageSize: number;
    total: number;
    onPage: (page: number) => void;
}): import("react").JSX.Element | null;
/**
 * Search box that finds catalogue items (name, code or barcode) and hands the picked one back.
 * Services are left out: they hold no stock.
 */
export declare function ItemSearchPicker({ onPick, placeholder, className, exclude, includeServices, }: {
    onPick: (item: ItemDto) => void;
    placeholder?: string;
    className?: string;
    exclude?: string[];
    /** Stock screens leave services out (they hold no stock); supplier item mapping keeps them. */
    includeServices?: boolean;
}): import("react").JSX.Element;
