import { type PermissionDto, type RoleDto } from '@cmsr/shared';
type Props = {
    role: RoleDto | null;
    permissions: PermissionDto[];
    onSaved: (role: RoleDto) => void;
    onCancel: () => void;
};
export declare function RoleEditor({ role, permissions, onSaved, onCancel }: Props): import("react").JSX.Element;
export {};
