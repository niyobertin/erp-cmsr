import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateUserInput,
  ListUsersQuery,
  ResetPasswordResultDto,
  UpdateUserInput,
  UserDto,
  UserListDto,
  UserOptionsDto,
} from '@cmsr/shared';
import { api } from '../../lib/api.js';

function toQueryString(query: ListUsersQuery): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (value !== undefined && value !== '') params.set(key, String(value));
  return params.toString();
}

export function useUsers(query: ListUsersQuery) {
  return useQuery({
    queryKey: ['users', query],
    queryFn: () => api.get<UserListDto>(`/api/v1/users?${toQueryString(query)}`),
    placeholderData: keepPreviousData,
  });
}

export function useUserOptions() {
  return useQuery({
    queryKey: ['users', 'options'],
    queryFn: () => api.get<UserOptionsDto>('/api/v1/users/options'),
  });
}

/** Every user mutation refreshes the list and /me (the signed-in user may have changed their own role or branches). */
function useUserMutation<TInput, TResult = UserDto>(send: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['users'] });
      await queryClient.invalidateQueries({ queryKey: ['me'] });
    },
  });
}

export const useCreateUser = () =>
  useUserMutation((values: CreateUserInput) => api.post<UserDto>('/api/v1/users', values));
export const useUpdateUser = () =>
  useUserMutation((input: { id: string; values: UpdateUserInput }) =>
    api.put<UserDto>(`/api/v1/users/${input.id}`, input.values),
  );
/** Returns the one-time temporary password; it is shown once and never kept in the query cache. */
export const useResetPassword = () =>
  useUserMutation((id: string) =>
    api.post<ResetPasswordResultDto>(`/api/v1/users/${id}/reset-password`, {}),
  );
export const useSetPin = () =>
  useUserMutation((input: { id: string; pin: string | null }) =>
    api.put<UserDto>(`/api/v1/users/${input.id}/pin`, { pin: input.pin }),
  );
