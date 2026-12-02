import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateCustomerInput, CustomerDto, CustomerListDto, TaxpayerDto, UpdateCustomerInput } from '@cmsr/shared';
import { api } from '../../lib/api.js';

export type CustomersFilter = { q?: string; isBusiness?: boolean; active?: boolean; page?: number; pageSize?: number };

function toQueryString(query: CustomersFilter): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== '') params.set(key, String(value));
  return params.toString();
}

export function useCustomers(query: CustomersFilter, enabled = true) {
  return useQuery({
    queryKey: ['customers', query],
    queryFn: () => api.get<CustomerListDto>(`/api/v1/customers?${toQueryString(query)}`),
    placeholderData: keepPreviousData,
    enabled,
  });
}

function useCustomerMutation<TInput>(send: (input: TInput) => Promise<CustomerDto>) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: send, onSuccess: () => queryClient.invalidateQueries({ queryKey: ['customers'] }) });
}

export const useCreateCustomer = () =>
  useCustomerMutation((values: CreateCustomerInput) => api.post<CustomerDto>('/api/v1/customers', values));
export const useUpdateCustomer = () =>
  useCustomerMutation((input: { id: string; values: UpdateCustomerInput }) => api.put<CustomerDto>(`/api/v1/customers/${input.id}`, input.values));
export const useSetCustomerActive = () =>
  useCustomerMutation((input: { id: string; active: boolean }) =>
    api.patch<CustomerDto>(`/api/v1/customers/${input.id}/active`, { active: input.active }),
  );

/** GET /rra/taxpayers/:tin — "Check with RRA" (never cached: RRA status can change). */
export const useTaxpayerLookup = () => useMutation({ mutationFn: (tin: string) => api.get<TaxpayerDto>(`/api/v1/rra/taxpayers/${tin}`) });
