import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  BankAccountDto,
  BankAccountInput,
  CreatePayment,
  OpenDocumentsDto,
  PartyPaymentDto,
  PartyType,
} from '@cmsr/shared';
import { api } from '../../lib/api.js';
import { downloadFile } from '../../lib/download.js';

/** Documents a payment can be allocated to, and the credit / advance already held (CMSR-70). */
export const useOpenDocuments = (partyType: PartyType, partyId: string | null) =>
  useQuery({
    queryKey: ['payments', 'open-documents', partyType, partyId],
    queryFn: () => api.get<OpenDocumentsDto>(`/api/v1/payments/open-documents?partyType=${partyType}&partyId=${partyId}`),
    enabled: Boolean(partyId),
  });

export const recordPayment = (input: CreatePayment, idempotencyKey: string) =>
  api.postWithHeaders<PartyPaymentDto>('/api/v1/payments', input, { 'Idempotency-Key': idempotencyKey });

export const downloadPaymentReceipt = (payment: { id: string; paymentNo: number }) =>
  downloadFile(`/api/v1/payments/${payment.id}/receipt.pdf`, `payment-receipt-${payment.paymentNo}.pdf`);

export const useBankAccounts = (includeInactive = false) =>
  useQuery({
    queryKey: ['bank-accounts', { includeInactive }],
    queryFn: async () => (await api.get<{ data: BankAccountDto[] }>(`/api/v1/bank-accounts?includeInactive=${includeInactive}`)).data,
  });

function useBankMutation<T>(send: (input: T) => Promise<BankAccountDto>) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: send, onSuccess: () => queryClient.invalidateQueries({ queryKey: ['bank-accounts'] }) });
}
export const useCreateBankAccount = () => useBankMutation((input: BankAccountInput) => api.post<BankAccountDto>('/api/v1/bank-accounts', input));
export const useUpdateBankAccount = () =>
  useBankMutation((input: { id: string } & BankAccountInput) => api.put<BankAccountDto>(`/api/v1/bank-accounts/${input.id}`, input));
export const useSetBankAccountActive = () =>
  useBankMutation((input: { id: string; active: boolean }) => api.patch<BankAccountDto>(`/api/v1/bank-accounts/${input.id}/active`, { active: input.active }));
