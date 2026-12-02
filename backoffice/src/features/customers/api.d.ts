import type { CustomerDto, CustomerListDto, TaxpayerDto, UpdateCustomerInput } from '@cmsr/shared';
export type CustomersFilter = {
    q?: string;
    isBusiness?: boolean;
    active?: boolean;
    page?: number;
    pageSize?: number;
};
export declare function useCustomers(query: CustomersFilter, enabled?: boolean): import("@tanstack/react-query").UseQueryResult<CustomerListDto, Error>;
export declare const useCreateCustomer: () => import("@tanstack/react-query").UseMutationResult<CustomerDto, Error, {
    name: string;
    email?: unknown;
    tin?: unknown;
    priceGroup?: unknown;
    mobile?: unknown;
    address?: unknown;
    isBusiness?: boolean | undefined;
    creditLimit?: unknown;
    paymentTermDays?: unknown;
}, unknown>;
export declare const useUpdateCustomer: () => import("@tanstack/react-query").UseMutationResult<CustomerDto, Error, {
    id: string;
    values: UpdateCustomerInput;
}, unknown>;
export declare const useSetCustomerActive: () => import("@tanstack/react-query").UseMutationResult<CustomerDto, Error, {
    id: string;
    active: boolean;
}, unknown>;
/** GET /rra/taxpayers/:tin — "Check with RRA" (never cached: RRA status can change). */
export declare const useTaxpayerLookup: () => import("@tanstack/react-query").UseMutationResult<TaxpayerDto, Error, string, unknown>;
