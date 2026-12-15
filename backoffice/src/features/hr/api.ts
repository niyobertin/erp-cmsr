import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AttendanceDto,
  ContractInput,
  DepartmentDto,
  EmployeeDetailDto,
  EmployeeListDto,
  LeaveEntitlementDto,
  LeaveRequestDto,
  LeaveRequestInput,
  MyHrDto,
  SaveEntitlementsInput,
  ContractDto,
} from '@cmsr/shared';
import { api } from '../../lib/api.js';

const qs = (query: Record<string, unknown>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== '') params.set(key, String(value));
  return params.toString();
};

export const useDepartments = () => useQuery({ queryKey: ['hr', 'departments'], queryFn: async () => (await api.get<{ data: DepartmentDto[] }>('/api/v1/departments')).data });
export const useEmployees = (query: Record<string, unknown>) =>
  useQuery({ queryKey: ['hr', 'employees', query], queryFn: () => api.get<EmployeeListDto>(`/api/v1/employees?${qs(query)}`), placeholderData: keepPreviousData });
export const useEmployee = (id: string) => useQuery({ queryKey: ['hr', 'employee', id], queryFn: () => api.get<EmployeeDetailDto>(`/api/v1/employees/${id}`) });
export const useMyHr = () => useQuery({ queryKey: ['hr', 'me'], queryFn: () => api.get<MyHrDto>('/api/v1/employees/me') });
export const useAttendance = (query: Record<string, unknown>) =>
  useQuery({ queryKey: ['hr', 'attendance', query], queryFn: async () => (await api.get<{ data: AttendanceDto[] }>(`/api/v1/attendance?${qs(query)}`)).data });
export const useLeaveRequests = (query: Record<string, unknown>) =>
  useQuery({ queryKey: ['hr', 'leave', query], queryFn: async () => (await api.get<{ data: LeaveRequestDto[] }>(`/api/v1/leave-requests?${qs(query)}`)).data });
export const useEntitlements = () => useQuery({ queryKey: ['hr', 'entitlements'], queryFn: async () => (await api.get<{ data: LeaveEntitlementDto[] }>('/api/v1/leave-entitlements')).data });

/** Every HR change refreshes every HR query: balances, attendance and profiles depend on each other. */
function useHrMutation<TInput, TResult>(send: (input: TInput) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: send, onSuccess: () => client.invalidateQueries({ queryKey: ['hr'] }) });
}

export const useSaveDepartment = () =>
  useHrMutation(({ id, name, active }: { id?: string; name: string; active?: boolean }) => (id ? api.put<DepartmentDto>(`/api/v1/departments/${id}`, { name, active }) : api.post<DepartmentDto>('/api/v1/departments', { name })));
export const useDeleteDepartment = () => useHrMutation((id: string) => api.delete<void>(`/api/v1/departments/${id}`));
export const useSaveEmployee = () =>
  useHrMutation(({ id, ...body }: { id?: string } & Record<string, unknown>) => (id ? api.put<EmployeeDetailDto>(`/api/v1/employees/${id}`, body) : api.post<EmployeeDetailDto>('/api/v1/employees', body)));
export const useSetEmployeeActive = () => useHrMutation(({ id, active }: { id: string; active: boolean }) => api.post<EmployeeDetailDto>(`/api/v1/employees/${id}/${active ? 'reactivate' : 'deactivate'}`, {}));
export const useAddContract = () => useHrMutation(({ employeeId, ...body }: { employeeId: string } & ContractInput) => api.post<ContractDto>(`/api/v1/employees/${employeeId}/contracts`, body));
export const useEndContract = () => useHrMutation(({ employeeId, contractId, endDate }: { employeeId: string; contractId: string; endDate: string }) => api.put<ContractDto>(`/api/v1/employees/${employeeId}/contracts/${contractId}/end`, { endDate }));
export const useCheck = (kind: 'check-in' | 'check-out') => useHrMutation((employeeId?: string) => api.post<AttendanceDto>(`/api/v1/attendance/${kind}`, employeeId ? { employeeId } : {}));
export const useRequestLeave = () => useHrMutation((body: LeaveRequestInput) => api.post<LeaveRequestDto>('/api/v1/leave-requests', body));
export const useDecideLeave = () => useHrMutation(({ id, decision, note }: { id: string; decision: 'approve' | 'reject'; note?: string }) => api.post<LeaveRequestDto>(`/api/v1/leave-requests/${id}/${decision}`, { note }));
export const useSaveEntitlements = () => useHrMutation((body: SaveEntitlementsInput) => api.put<{ data: LeaveEntitlementDto[] }>('/api/v1/leave-entitlements', body));
