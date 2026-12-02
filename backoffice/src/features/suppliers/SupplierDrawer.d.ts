import { type SupplierDto } from '@cmsr/shared';
/**
 * Supplier drawer (CMSR-41): Details form (TIN check with RRA fills the name), Item mappings
 * (supplier item code → our item) and a Statement placeholder until step 50.
 */
export declare function SupplierDrawer({ open, supplier: initialSupplier, canWrite, onClose, onSaved, }: {
    open: boolean;
    supplier: SupplierDto | null;
    canWrite: boolean;
    onClose: () => void;
    onSaved: (supplier: SupplierDto, created: boolean) => void;
}): import("react").JSX.Element;
