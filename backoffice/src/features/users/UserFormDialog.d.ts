import { type UserDto, type UserOptionsDto } from '@cmsr/shared';
export declare function UserFormDialog({ open, user, options, onClose, onSaved, }: {
    open: boolean;
    user: UserDto | null;
    options: UserOptionsDto;
    onClose: () => void;
    onSaved: (user: UserDto, created: boolean) => void;
}): import("react").JSX.Element;
