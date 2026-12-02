import { type DeviceDto } from '@cmsr/shared';
export declare function DeviceFormDialog({ open, branchId, onClose, onSaved, }: {
    open: boolean;
    branchId: string;
    onClose: () => void;
    onSaved: (device: DeviceDto) => void;
}): import("react").JSX.Element;
/** The device form itself, used in the dialog and in the first-run setup. */
export declare function DeviceForm({ branchId, onCancel, onSaved, className, stickyFooter, }: {
    branchId: string;
    onCancel?: () => void;
    onSaved: (device: DeviceDto) => void;
    className?: string;
    /** Inside a Drawer: keep the buttons visible at the bottom while the form scrolls. */
    stickyFooter?: boolean;
}): import("react").JSX.Element;
