import { type ItemDto } from '@cmsr/shared';
/** Read-only view of one item (CMSR-34): every RRA attribute, prices, flags and stock per branch. */
export declare function ItemDetailsDialog({ open, item, canManage, onClose, onEdit, }: {
    open: boolean;
    item: ItemDto;
    canManage: boolean;
    onClose: () => void;
    onEdit: () => void;
}): import("react").JSX.Element;
