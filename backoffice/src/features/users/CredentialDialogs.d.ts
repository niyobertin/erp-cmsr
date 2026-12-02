import { type UserDto } from '@cmsr/shared';
/**
 * Two steps: confirm, then show the one-time temporary password from the API. It lives only in this
 * component's state and is gone when the dialog closes.
 */
export declare function ResetPasswordDialog({ open, user, onClose, onDone, }: {
    open: boolean;
    user: UserDto;
    onClose: () => void;
    onDone: (notice: string) => void;
}): import("react").JSX.Element;
export declare function PinDialog({ open, user, onClose, onDone, }: {
    open: boolean;
    user: UserDto;
    onClose: () => void;
    onDone: (notice: string) => void;
}): import("react").JSX.Element;
