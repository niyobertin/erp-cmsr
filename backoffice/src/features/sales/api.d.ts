import type { SalesInvoiceDetailDto, SalesInvoiceListDto } from '@cmsr/shared';
export type InvoicesFilter = {
    q?: string;
    status?: string;
    label?: string;
    from?: string;
    to?: string;
    page?: number;
    pageSize?: number;
};
export declare const useInvoices: (filter: InvoicesFilter) => import("@tanstack/react-query").UseQueryResult<SalesInvoiceListDto, Error>;
export declare const useInvoice: (id: string | null) => import("@tanstack/react-query").UseQueryResult<SalesInvoiceDetailDto, Error>;
