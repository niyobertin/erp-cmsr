import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CREDIT_METHOD_CD } from '@cmsr/shared';
import type {
  RefundSaleInput,
  CustomerCreditDto,
  OverrideRequest,
  OverrideTokenDto,
  PosBootstrapDto,
  CreateSale,
  CreatedSaleDto,
  InvoiceSalesOrderInput,
  InvoicedSalesOrderDto,
  SaleQuoteDto,
  SalesOrder,
  SalesOrderDetailDto,
  SalesOrderListDto,
  CreatedProformaDto,
  CreateProforma,
  ConvertProformaInput,
  ProformaDetailDto,
  ProformaListDto,
  InvoiceCopyDto,
  SalesInvoiceDetailDto,
  SalesInvoiceListDto,
} from '@cmsr/shared';
import { api } from '../../lib/api.js';

export type InvoicesFilter = {
  q?: string;
  status?: string;
  label?: string;
  from?: string;
  to?: string;
  /** CMSR-55: only credit invoices / only invoices still owing money. */
  creditOnly?: boolean;
  openBalance?: boolean;
  customerId?: string;
  page?: number;
  pageSize?: number;
};

const qs = (query: Record<string, unknown>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (value !== undefined && value !== '' && value !== false) params.set(key, String(value));
  return params.toString();
};

export const useInvoices = (filter: InvoicesFilter) =>
  useQuery({
    queryKey: ['invoices', filter],
    queryFn: () => api.get<SalesInvoiceListDto>(`/api/v1/sales/invoices?${qs(filter)}`),
    placeholderData: keepPreviousData,
  });

export const useTrainingInvoices = (filter: InvoicesFilter) =>
  useQuery({
    queryKey: ['training-invoices', filter],
    queryFn: () => api.get<SalesInvoiceListDto>(`/api/v1/training/sales/invoices?${qs(filter)}`),
    placeholderData: keepPreviousData,
  });

export const useInvoice = (id: string | null) =>
  useQuery({
    queryKey: ['invoices', 'detail', id],
    queryFn: () => api.get<SalesInvoiceDetailDto>(`/api/v1/sales/invoices/${id}`),
    enabled: Boolean(id),
  });

export const useInvoiceCopies = (id: string | null) =>
  useQuery({
    queryKey: ['invoices', 'copies', id],
    queryFn: () => api.get<InvoiceCopyDto[]>(`/api/v1/sales/invoices/${id}/copies`),
    enabled: Boolean(id),
  });

export const refundInvoice = (id: string, input: RefundSaleInput, idempotencyKey: string) =>
  api.postWithHeaders<CreatedSaleDto>(`/api/v1/sales/invoices/${id}/refund`, input, { 'Idempotency-Key': idempotencyKey });

export const createInvoiceCopy = (id: string, idempotencyKey: string) =>
  api.postWithHeaders<CreatedSaleDto>(
    `/api/v1/sales/invoices/${id}/copy`,
    {},
    { 'Idempotency-Key': idempotencyKey },
  );

export type ProformaFilter = { q?: string; status?: string; page?: number; pageSize?: number };

export const useProformas = (filter: ProformaFilter) =>
  useQuery({
    queryKey: ['proformas', filter],
    queryFn: () => api.get<ProformaListDto>(`/api/v1/proformas?${qs(filter)}`),
    placeholderData: keepPreviousData,
  });

export const useProforma = (id: string | null) =>
  useQuery({
    queryKey: ['proformas', 'detail', id],
    queryFn: () => api.get<ProformaDetailDto>(`/api/v1/proformas/${id}`),
    enabled: Boolean(id),
  });

export const createProforma = (input: CreateProforma, idempotencyKey: string) =>
  api.postWithHeaders<CreatedProformaDto>(
    '/api/v1/proformas',
    input,
    { 'Idempotency-Key': idempotencyKey },
  );

export const convertProforma = (
  id: string,
  input: ConvertProformaInput,
  confirmPriceChanges: boolean,
  idempotencyKey: string,
) =>
  api.postWithHeaders<CreatedSaleDto>(
    `/api/v1/proformas/${id}/convert?confirmPriceChanges=${confirmPriceChanges}`,
    input,
    { 'Idempotency-Key': idempotencyKey },
  );

export const emailProforma = (id: string, to: string) =>
  api.post<{ sent: true }>(`/api/v1/proformas/${id}/email`, { to });

/* ---------- Sales orders and wholesale invoices (CMSR-55) ---------- */

export type SalesOrderFilter = { q?: string; status?: string; customerId?: string; page?: number; pageSize?: number };

export const useSalesOrders = (filter: SalesOrderFilter) =>
  useQuery({
    queryKey: ['sales-orders', filter],
    queryFn: () => api.get<SalesOrderListDto>(`/api/v1/sales-orders?${qs(filter)}`),
    placeholderData: keepPreviousData,
  });

export const useSalesOrder = (id: string | null) =>
  useQuery({
    queryKey: ['sales-orders', 'detail', id],
    queryFn: () => api.get<SalesOrderDetailDto>(`/api/v1/sales-orders/${id}`),
    enabled: Boolean(id),
  });

export const saveSalesOrder = (input: SalesOrder, id?: string) =>
  id
    ? api.put<SalesOrderDetailDto>(`/api/v1/sales-orders/${id}`, input)
    : api.post<SalesOrderDetailDto>('/api/v1/sales-orders', input);

export const confirmSalesOrder = (id: string) =>
  api.post<SalesOrderDetailDto>(`/api/v1/sales-orders/${id}/confirm`, {});

export const cancelSalesOrder = (id: string) =>
  api.post<SalesOrderDetailDto>(`/api/v1/sales-orders/${id}/cancel`, {});

export const invoiceSalesOrder = (id: string, input: InvoiceSalesOrderInput, idempotencyKey: string) =>
  api.postWithHeaders<InvoicedSalesOrderDto>(`/api/v1/sales-orders/${id}/invoice`, input, {
    'Idempotency-Key': idempotencyKey,
  });

/** Prices a cart (no payments): the exact total with VAT, before the payment is chosen. */
export const quoteCart = (input: Pick<CreateSale, 'customerId' | 'lines'>) =>
  api.post<SaleQuoteDto>('/api/v1/sales/quote', { ...input, payments: [] });

export const createWholesaleInvoice = (input: CreateSale, idempotencyKey: string) =>
  api.postWithHeaders<CreatedSaleDto>('/api/v1/sales/invoices', input, { 'Idempotency-Key': idempotencyKey });

/** Payment methods of the till (RRA code class 07), shared with the POS bootstrap. Credit (02) is handled by the credit toggle. */
export const usePaymentMethods = () =>
  useQuery({
    queryKey: ['pos', 'bootstrap'],
    queryFn: () => api.get<PosBootstrapDto>('/api/v1/pos/bootstrap'),
    staleTime: 60_000,
    select: (data) => data.paymentMethods.filter((method) => method.cd !== CREDIT_METHOD_CD),
  });

/* ---------- Credit limit and manager override (CMSR-40) ---------- */

/** Limit, outstanding and available credit of a customer; only read when the customer is known. */
export const useCustomerCredit = (customerId: string | null) =>
  useQuery({
    queryKey: ['customers', 'credit', customerId],
    queryFn: () => api.get<CustomerCreditDto>(`/api/v1/customers/${customerId}/credit`),
    enabled: Boolean(customerId),
    staleTime: 10_000,
  });

/** A manager allows ONE credit sale above the limit: their username + POS PIN give a single-use token. */
export const requestCreditOverride = (input: OverrideRequest) =>
  api.post<OverrideTokenDto>('/api/v1/auth/override', input);
