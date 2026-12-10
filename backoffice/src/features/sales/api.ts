import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type {
  CreatedSaleDto,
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
  page?: number;
  pageSize?: number;
};

const qs = (query: Record<string, unknown>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (value !== undefined && value !== '') params.set(key, String(value));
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
