import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
const qs = (query) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query))
        if (value !== undefined && value !== '')
            params.set(key, String(value));
    return params.toString();
};
export const useInvoices = (filter) => useQuery({ queryKey: ['invoices', filter], queryFn: () => api.get(`/api/v1/sales/invoices?${qs(filter)}`), placeholderData: keepPreviousData });
export const useInvoice = (id) => useQuery({ queryKey: ['invoices', 'detail', id], queryFn: () => api.get(`/api/v1/sales/invoices/${id}`), enabled: Boolean(id) });
//# sourceMappingURL=api.js.map