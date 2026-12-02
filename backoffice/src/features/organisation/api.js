import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
export const orgKeys = {
    companies: ['companies'],
    company: (id) => ['companies', id],
    branches: (companyId) => ['companies', companyId, 'branches'],
    devices: (branchId) => ['branches', branchId, 'devices'],
    device: (id) => ['devices', id],
};
export function useCompanies() {
    return useQuery({
        queryKey: orgKeys.companies,
        queryFn: async () => (await api.get('/api/v1/companies')).data,
    });
}
export function useCompany(id) {
    return useQuery({
        queryKey: orgKeys.company(id),
        queryFn: () => api.get(`/api/v1/companies/${id}`),
    });
}
export function useSaveCompany() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input) => input.id
            ? api.put(`/api/v1/companies/${input.id}`, input.values)
            : api.post('/api/v1/companies', input.values),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: orgKeys.companies }),
    });
}
export function useBranches(companyId) {
    return useQuery({
        queryKey: orgKeys.branches(companyId),
        queryFn: async () => (await api.get(`/api/v1/companies/${companyId}/branches`)).data,
    });
}
export function useSaveBranch(companyId) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input) => input.id
            ? api.put(`/api/v1/branches/${input.id}`, input.values)
            : api.post(`/api/v1/companies/${companyId}/branches`, input.values),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: orgKeys.companies });
            // The first branch may have been assigned to the signed-in user.
            await queryClient.invalidateQueries({ queryKey: ['me'] });
        },
    });
}
export function useBranchDevices(branchId) {
    return useQuery({
        queryKey: orgKeys.devices(branchId ?? ''),
        queryFn: async () => (await api.get(`/api/v1/branches/${branchId}/devices`)).data,
        enabled: Boolean(branchId),
    });
}
export function useCreateDevice(branchId) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (values) => api.post(`/api/v1/branches/${branchId}/devices`, values),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: orgKeys.devices(branchId) });
            await queryClient.invalidateQueries({ queryKey: orgKeys.companies });
        },
    });
}
export function useDevice(id) {
    return useQuery({
        queryKey: orgKeys.device(id),
        queryFn: () => api.get(`/api/v1/devices/${id}`),
    });
}
export function useInitializeDevice(id) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: () => api.post(`/api/v1/devices/${id}/initialize`),
        onSuccess: async (device) => {
            queryClient.setQueryData(orgKeys.device(id), device);
            await queryClient.invalidateQueries({ queryKey: orgKeys.devices(device.branchId) });
            await queryClient.invalidateQueries({ queryKey: orgKeys.companies });
        },
    });
}
//# sourceMappingURL=api.js.map