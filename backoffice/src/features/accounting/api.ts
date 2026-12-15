import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AccountDto,
  BalanceSheetDto,
  PeriodDto,
  ProfitLossDto,
  TrialBalanceDto,
  AgeingDto,
  CreateExpense,
  CreateReconciliation,
  ExpenseDto,
  ExpenseListDto,
  ReconciliationDetailDto,
  ReconciliationDto,
  SaveMatches,
  CreateAccount,
  GlEntryDto,
  GlEntryListDto,
  LedgerDto,
  ManualEntry,
  PostingRuleDto,
  SavePostingRules,
} from '@cmsr/shared';
import { api, refreshAccessToken, session } from '../../lib/api.js';
import { downloadFile } from '../../lib/download.js';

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

/* ---------- CMSR-72: ageing, expenses, bank reconciliation ---------- */

export const useAgeing = (kind: 'AR' | 'AP', asOf: string) =>
  useQuery({ queryKey: ['accounting', 'ageing', kind, asOf], queryFn: () => api.get<AgeingDto>(`/api/v1/${kind.toLowerCase()}/ageing?${qs({ asOf })}`) });
export const downloadAgeing = (kind: 'AR' | 'AP', asOf: string, format: 'csv' | 'xls' | 'pdf') =>
  downloadFile(`/api/v1/${kind.toLowerCase()}/ageing?${qs({ asOf, format })}`, `${kind.toLowerCase()}-ageing.${format}`);

export type ExpensesFilter = { from?: string; to?: string; accountId?: string; page?: number; pageSize?: number };
export const useExpenses = (filter: ExpensesFilter) =>
  useQuery({ queryKey: ['accounting', 'expenses', filter], queryFn: () => api.get<ExpenseListDto>(`/api/v1/expenses?${qs(filter)}`) });
export const useCreateExpense = () => useAccountingMutation((input: CreateExpense) => api.post<ExpenseDto>('/api/v1/expenses', input));

/** PUT the raw receipt file (PDF, JPG, PNG; up to 5 MB) to an expense. */
export async function uploadExpenseFile(id: string, file: File): Promise<ExpenseDto> {
  const baseUrl = import.meta.env.VITE_API_BASE_URL ?? '';
  const send = (token: string | null) =>
    fetch(`${baseUrl}/api/v1/expenses/${id}/attachment`, {
      method: 'PUT',
      credentials: 'include',
      headers: {
        'content-type': file.type,
        'x-file-name': encodeURIComponent(file.name),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(session.getBranchId() ? { 'x-branch-id': session.getBranchId()! } : {}),
      },
      body: file,
    });
  let response = await send(session.getAccessToken());
  if (response.status === 401) response = await send(await refreshAccessToken());
  const body = (await response.json().catch(() => null)) as (ExpenseDto & { error?: { message?: string } }) | null;
  if (!response.ok) throw new Error(body?.error?.message ?? `Upload failed (${response.status})`);
  return body as ExpenseDto;
}
export const openExpenseFile = (expense: { id: string; attachment: { name: string } | null }) =>
  downloadFile(`/api/v1/expenses/${expense.id}/attachment`, expense.attachment?.name ?? 'receipt');

export const useReconciliations = () =>
  useQuery({ queryKey: ['accounting', 'reconciliations'], queryFn: () => api.get<ReconciliationDto[]>('/api/v1/bank/reconciliations') });
export const useReconciliation = (id: string | null) =>
  useQuery({ queryKey: ['accounting', 'reconciliation', id], queryFn: () => api.get<ReconciliationDetailDto>(`/api/v1/bank/reconciliations/${id}`), enabled: Boolean(id) });
export const useCreateReconciliation = () => useAccountingMutation((input: CreateReconciliation) => api.post<ReconciliationDto>('/api/v1/bank/reconciliations', input));
export const useImportStatement = (id: string) => useAccountingMutation((csv: string) => api.post<{ imported: number; skipped: number }>(`/api/v1/bank/reconciliations/${id}/statement-lines`, { csv }));
export const useSaveMatches = (id: string) => useAccountingMutation((input: SaveMatches) => api.put<ReconciliationDetailDto>(`/api/v1/bank/reconciliations/${id}/matches`, input));
export const useCloseReconciliation = (id: string) => useAccountingMutation(() => api.post<ReconciliationDto>(`/api/v1/bank/reconciliations/${id}/close`, {}));

/* ---------- CMSR-73: financial statements and the month-end close ---------- */
export type StatementKind = 'trial-balance' | 'profit-loss' | 'balance-sheet';
type Params = Record<string, string | undefined>;
export const useTrialBalance = (params: Params) =>
  useQuery({ queryKey: ['accounting', 'trial-balance', params], queryFn: () => api.get<TrialBalanceDto>(`/api/v1/accounting/trial-balance?${qs(params)}`) });
export const useProfitLoss = (params: Params) =>
  useQuery({ queryKey: ['accounting', 'profit-loss', params], queryFn: () => api.get<ProfitLossDto>(`/api/v1/accounting/profit-loss?${qs(params)}`) });
export const useBalanceSheet = (params: Params) =>
  useQuery({ queryKey: ['accounting', 'balance-sheet', params], queryFn: () => api.get<BalanceSheetDto>(`/api/v1/accounting/balance-sheet?${qs(params)}`) });
export const downloadStatement = (kind: StatementKind, params: Params, format: 'csv' | 'xls' | 'pdf') =>
  downloadFile(`/api/v1/accounting/${kind}?${qs({ ...params, format })}`, `${kind}.${format}`);
export const usePeriods = () => useQuery({ queryKey: ['accounting', 'periods'], queryFn: () => api.get<PeriodDto[]>('/api/v1/accounting/periods') });
export const useClosePeriod = () => useAccountingMutation((period: string) => api.post<PeriodDto>(`/api/v1/accounting/periods/${period}/close`, {}));
