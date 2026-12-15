import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MarkPaidInput, PayrollRunDetailDto, PayrollRunDto, PayslipDto, StatutoryRateDto, UpdatePayslipInput } from '@cmsr/shared';
import { api } from '../../lib/api.js';

export const useRuns = () => useQuery({ queryKey: ['payroll', 'runs'], queryFn: async () => (await api.get<{ data: PayrollRunDto[] }>('/api/v1/payroll/runs')).data });
export const useRun = (id: string) => useQuery({ queryKey: ['payroll', 'run', id], queryFn: () => api.get<PayrollRunDetailDto>(`/api/v1/payroll/runs/${id}`) });
export const useRates = () => useQuery({ queryKey: ['payroll', 'rates'], queryFn: async () => (await api.get<{ data: StatutoryRateDto[] }>('/api/v1/payroll/rates')).data });

function usePayrollMutation<TInput, TResult>(send: (input: TInput) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: send, onSuccess: () => client.invalidateQueries({ queryKey: ['payroll'] }) });
}
export const useCreateRun = () => usePayrollMutation((period: string) => api.post<PayrollRunDetailDto>('/api/v1/payroll/runs', { period }));
export const useUpdatePayslip = () => usePayrollMutation(({ runId, payslipId, ...body }: { runId: string; payslipId: string } & UpdatePayslipInput) => api.put<PayslipDto>(`/api/v1/payroll/runs/${runId}/payslips/${payslipId}`, body));
export const useApproveRun = () => usePayrollMutation((id: string) => api.post<PayrollRunDetailDto>(`/api/v1/payroll/runs/${id}/approve`, {}));
export const useMarkPaid = () => usePayrollMutation(({ id, ...body }: { id: string } & MarkPaidInput) => api.post<PayrollRunDetailDto>(`/api/v1/payroll/runs/${id}/mark-paid`, body));
export const useSaveRate = () => usePayrollMutation((body: { code: string; validFrom: string; verified: boolean; value: unknown }) => api.put<StatutoryRateDto>('/api/v1/payroll/rates', body));
