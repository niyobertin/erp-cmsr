import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AccountDto,
  CreateAccount,
  GlEntryDto,
  GlEntryListDto,
  LedgerDto,
  ManualEntry,
  PostingRuleDto,
  SavePostingRules,
} from '@cmsr/shared';
import { api } from '../../lib/api.js';

const qs = (query: Record<string, unknown>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== '') params.set(key, String(value));
  return params.toString();
};

export const useAccounts = () => useQuery({ queryKey: ['accounting', 'accounts'], queryFn: () => api.get<AccountDto[]>('/api/v1/accounts') });

export const useLedger = (accountId: string | null, range: { from?: string; to?: string }) =>
  useQuery({
    queryKey: ['accounting', 'ledger', accountId, range],
    queryFn: () => api.get<LedgerDto>(`/api/v1/accounts/${accountId}/ledger?${qs(range)}`),
    enabled: Boolean(accountId),
  });

export type EntriesFilter = { from?: string; to?: string; sourceType?: string; accountId?: string; page?: number; pageSize?: number };
export const useEntries = (filter: EntriesFilter) =>
  useQuery({ queryKey: ['accounting', 'entries', filter], queryFn: () => api.get<GlEntryListDto>(`/api/v1/journal-entries?${qs(filter)}`) });

export const usePostingRules = () => useQuery({ queryKey: ['accounting', 'rules'], queryFn: () => api.get<PostingRuleDto[]>('/api/v1/posting-rules') });

function useAccountingMutation<T, R>(send: (input: T) => Promise<R>) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: send, onSuccess: () => queryClient.invalidateQueries({ queryKey: ['accounting'] }) });
}
export const useCreateAccount = () => useAccountingMutation((input: CreateAccount) => api.post<AccountDto>('/api/v1/accounts', input));
export const useSetAccountActive = () =>
  useAccountingMutation((input: { id: string; active: boolean }) => api.patch<AccountDto>(`/api/v1/accounts/${input.id}`, { active: input.active }));
export const useCreateEntry = () => useAccountingMutation((input: ManualEntry) => api.post<GlEntryDto>('/api/v1/journal-entries', input));
export const useReverseEntry = () => useAccountingMutation((id: string) => api.post<GlEntryDto>(`/api/v1/journal-entries/${id}/reverse`, {}));
export const useSaveRules = () => useAccountingMutation((input: SavePostingRules) => api.put<PostingRuleDto[]>('/api/v1/posting-rules', input));
