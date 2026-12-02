import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
const qs = (query) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query))
        if (value !== undefined && value !== '')
            params.set(key, String(value));
    return params.toString();
};
export const useInvoices = (filter) => useQuery({
    queryKey: ['invoices', filter],
    queryFn: () => api.get(`/api/v1/sales/invoices?${qs(filter)}`),
    placeholderData: keepPreviousData,
});
export const useTrainingInvoices = (filter) => useQuery({
    queryKey: ['training-invoices', filter],
    queryFn: () => api.get(`/api/v1/training/sales/invoices?${qs(filter)}`),
    placeholderData: keepPreviousData,
});
export const useInvoice = (id) => useQuery({
    queryKey: ['invoices', 'detail', id],
    queryFn: () => api.get(`/api/v1/sales/invoices/${id}`),
    enabled: Boolean(id),
});
export const useInvoiceCopies = (id) => useQuery({
    queryKey: ['invoices', 'copies', id],
    queryFn: () => api.get(`/api/v1/sales/invoices/${id}/copies`),
    enabled: Boolean(id),
});
export const createInvoiceCopy = (id, idempotencyKey) => api.postWithHeaders(`/api/v1/sales/invoices/${id}/copy`, {}, { 'Idempotency-Key': idempotencyKey });
//# sourceMappingURL=api.js.map