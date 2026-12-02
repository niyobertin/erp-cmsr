import { type ItemDto } from '@cmsr/shared';
/**
 * Item form > Composition (CMSR-37): the components consumed per 1 unit of this item, with their cost
 * and the total unit cost. Saved on its own (PUT /items/:id/components replaces the whole list).
 */
export declare function CompositionEditor({ item, canManage }: {
    item: ItemDto;
    canManage: boolean;
}): import("react").JSX.Element;
