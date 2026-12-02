import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
/** Receipt printers of the active branch (CMSR-61); the default printer comes first. */
export function usePrinters(includeInactive = false) {
    return useQuery({
        queryKey: ['printers', { includeInactive }],
        queryFn: async () => (await api.get(`/api/v1/printers?includeInactive=${includeInactive}`)).data,
        staleTime: 30_000,
    });
}
function usePrinterMutation(send) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: send,
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ['printers'] }),
    });
}
export const useCreatePrinter = () => usePrinterMutation((input) => api.post('/api/v1/printers', input));
export const useUpdatePrinter = () => usePrinterMutation((input) => api.put(`/api/v1/printers/${input.id}`, input));
export const useSetPrinterActive = () => usePrinterMutation((input) => api.patch(`/api/v1/printers/${input.id}/active`, { active: input.active }));
/** Sends a short test slip, so an address can be checked before the first sale. */
export function useTestPrinter() {
    return useMutation({
        mutationFn: (id) => api.post(`/api/v1/printers/${id}/test`),
    });
}
//# sourceMappingURL=api.js.map