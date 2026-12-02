import { type ItemDto } from '@cmsr/shared';
/**
 * Create and edit form for an item (CMSR-34). The itemCd is never editable: "generated when you save"
 * for a new item, read-only with a copy button afterwards. After the item reached RRA (item.locked),
 * product type, origin and units are read-only too.
 */
export declare function ItemFormDialog({ open, item: initialItem, onClose, onSaved, }: {
    open: boolean;
    item: ItemDto | null;
    onClose: () => void;
    onSaved: (item: ItemDto, created: boolean) => void;
}): import("react").JSX.Element;
