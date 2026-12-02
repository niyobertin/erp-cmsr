import type { CreateRoleInput, PermissionDto, RoleDto, UpdateRoleInput } from '@cmsr/shared';
export declare function useRoles(): import("@tanstack/react-query").UseQueryResult<RoleDto[], Error>;
export declare function usePermissions(): import("@tanstack/react-query").UseQueryResult<PermissionDto[], Error>;
export declare function useSaveRole(): import("@tanstack/react-query").UseMutationResult<RoleDto, Error, {
    id?: string;
    values: CreateRoleInput | UpdateRoleInput;
}, unknown>;
