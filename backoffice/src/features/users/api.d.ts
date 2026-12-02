import type { ListUsersQuery, ResetPasswordResultDto, UpdateUserInput, UserDto, UserListDto, UserOptionsDto } from '@cmsr/shared';
export declare function useUsers(query: ListUsersQuery): import("@tanstack/react-query").UseQueryResult<UserListDto, Error>;
export declare function useUserOptions(): import("@tanstack/react-query").UseQueryResult<UserOptionsDto, Error>;
export declare const useCreateUser: () => import("@tanstack/react-query").UseMutationResult<UserDto, Error, {
    username: string;
    fullName: string;
    password: string;
    roleId: string;
    branchIds: string[];
    phone?: string | undefined;
    email?: string | undefined;
    pin?: string | undefined;
}, unknown>;
export declare const useUpdateUser: () => import("@tanstack/react-query").UseMutationResult<UserDto, Error, {
    id: string;
    values: UpdateUserInput;
}, unknown>;
/** Returns the one-time temporary password; it is shown once and never kept in the query cache. */
export declare const useResetPassword: () => import("@tanstack/react-query").UseMutationResult<ResetPasswordResultDto, Error, string, unknown>;
export declare const useSetPin: () => import("@tanstack/react-query").UseMutationResult<UserDto, Error, {
    id: string;
    pin: string | null;
}, unknown>;
