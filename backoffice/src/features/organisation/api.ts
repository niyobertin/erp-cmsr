import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  BranchDto,
  CompanyDto,
  CreateBranchInput,
  CreateCompanyInput,
  CreateDeviceInput,
  DeviceDto,
  UpdateBranchInput,
  UpdateDeviceInput,
  UpdateCompanyInput,
} from '@cmsr/shared';
import { api } from '../../lib/api.js';

export const orgKeys = {
  companies: ['companies'] as const,
  company: (id: string) => ['companies', id] as const,
  branches: (companyId: string) => ['companies', companyId, 'branches'] as const,
  devices: (branchId: string) => ['branches', branchId, 'devices'] as const,
  device: (id: string) => ['devices', id] as const,
};

export function useCompanies() {
  return useQuery({
    queryKey: orgKeys.companies,
    queryFn: async () => (await api.get<{ data: CompanyDto[] }>('/api/v1/companies')).data,
  });
}

export function useCompany(id: string) {
  return useQuery({
    queryKey: orgKeys.company(id),
    queryFn: () => api.get<CompanyDto>(`/api/v1/companies/${id}`),
  });
}

export function useSaveCompany() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { id?: string; values: CreateCompanyInput | UpdateCompanyInput }) =>
      input.id
        ? api.put<CompanyDto>(`/api/v1/companies/${input.id}`, input.values)
        : api.post<CompanyDto>('/api/v1/companies', input.values),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: orgKeys.companies }),
  });
}

export function useDeleteCompany() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/api/v1/companies/${id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: orgKeys.companies });
      await queryClient.invalidateQueries({ queryKey: ['me'] });
    },
  });
}

export function useBranches(companyId: string) {
  return useQuery({
    queryKey: orgKeys.branches(companyId),
    queryFn: async () =>
      (await api.get<{ data: BranchDto[] }>(`/api/v1/companies/${companyId}/branches`)).data,
  });
}

export function useSaveBranch(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { id?: string; values: CreateBranchInput | UpdateBranchInput }) =>
      input.id
        ? api.put<BranchDto>(`/api/v1/branches/${input.id}`, input.values)
        : api.post<BranchDto>(`/api/v1/companies/${companyId}/branches`, input.values),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: orgKeys.companies });
      // The first branch may have been assigned to the signed-in user.
      await queryClient.invalidateQueries({ queryKey: ['me'] });
    },
  });
}

export function useBranchDevices(branchId: string | null) {
  return useQuery({
    queryKey: orgKeys.devices(branchId ?? ''),
    queryFn: async () =>
      (await api.get<{ data: DeviceDto[] }>(`/api/v1/branches/${branchId}/devices`)).data,
    enabled: Boolean(branchId),
  });
}

export function useCreateDevice(branchId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (values: CreateDeviceInput) =>
      api.post<DeviceDto>(`/api/v1/branches/${branchId}/devices`, values),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: orgKeys.devices(branchId) });
      await queryClient.invalidateQueries({ queryKey: orgKeys.companies });
    },
  });
}

export function useUpdateDevice(id: string, branchId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (values: UpdateDeviceInput) => api.put<DeviceDto>(`/api/v1/devices/${id}`, values),
    onSuccess: async (device) => {
      queryClient.setQueryData(orgKeys.device(id), device);
      await queryClient.invalidateQueries({ queryKey: orgKeys.devices(branchId) });
    },
  });
}

export function useDevice(id: string) {
  return useQuery({
    queryKey: orgKeys.device(id),
    queryFn: () => api.get<DeviceDto>(`/api/v1/devices/${id}`),
  });
}

export function useInitializeDevice(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<DeviceDto>(`/api/v1/devices/${id}/initialize`),
    onSuccess: async (device) => {
      queryClient.setQueryData(orgKeys.device(id), device);
      await queryClient.invalidateQueries({ queryKey: orgKeys.devices(device.branchId) });
      await queryClient.invalidateQueries({ queryKey: orgKeys.companies });
    },
  });
}
