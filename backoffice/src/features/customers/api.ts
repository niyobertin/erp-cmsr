import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateCustomerInput, CustomerDto, CustomerListDto, StatementDto, TaxpayerDto, UpdateCustomerInput } from '@cmsr/shared';
import { api } from '../../lib/api.js';
import { downloadFile } from '../../lib/download.js';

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

/** Customer statement (CMSR-40): credit invoices, refunds and the running balance of a period. */
export type StatementRange = { from?: string; to?: string };
const rangeQuery = (range: StatementRange) => {
  const params = new URLSearchParams();
  if (range.from) params.set('from', range.from);
  if (range.to) params.set('to', range.to);
  const text = params.toString();
  return text ? `?${text}` : '';
};

export const useStatement = (customerId: string | null, range: StatementRange) =>
  useQuery({
    queryKey: ['customers', 'statement', customerId, range],
    queryFn: () => api.get<StatementDto>(`/api/v1/customers/${customerId}/statement${rangeQuery(range)}`),
    enabled: Boolean(customerId),
  });

export const downloadStatementPdf = (customer: { id: string; custNo: string }, range: StatementRange) =>
  downloadFile(`/api/v1/customers/${customer.id}/statement.pdf${rangeQuery(range)}`, `statement-${customer.custNo}.pdf`);
