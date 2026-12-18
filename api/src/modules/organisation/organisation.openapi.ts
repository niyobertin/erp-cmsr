import { PERMISSIONS, createBranchSchema, createCompanySchema, updateBranchSchema, updateCompanyWithTinSchema } from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const tag = 'Organisation';
const manage = [PERMISSIONS.SETTINGS_MANAGE] as const;
const read = [PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW] as const;

const companySchema = registry.register(
  'Company',
  z.object({
    id: z.string().uuid(),
    tin: z.string().nullable().openapi({ example: '999991130', description: 'RRA TIN (9 digits); null until the taxpayer has one. Fixed once a device is initialized.' }),
    legalName: z.string().openapi({ example: 'KIGALI MART LTD', description: 'taxprNm' }),
    tradeName: z.string().openapi({ example: 'Kigali Mart', description: 'trdeNm' }),
    addressLine1: z.string().openapi({ example: 'KN 5 St.' }),
    addressLine2: z.string().nullable().openapi({ example: 'Gasabo, Jali' }),
    addressLine3: z.string().nullable().openapi({ example: 'Kigali, Rwanda' }),
    phone: z.string().nullable(),
    email: z.string().nullable(),
    vatRegistered: z.boolean(),
    currency: z.string().openapi({ example: 'RWF' }),
    branchCount: z.number().int(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  }),
);

const branchSchema = registry.register(
  'Branch',
  z.object({
    id: z.string().uuid(),
    companyId: z.string().uuid(),
    bhfId: z.string().openapi({ example: '00', description: 'RRA branch ID (2 digits). "00" is the head office.' }),
    name: z.string().openapi({ example: 'Head office' }),
    isHq: z.boolean().openapi({ description: 'True for bhfId "00"; exactly one per company' }),
    province: z.string().nullable(),
    district: z.string().nullable(),
    sector: z.string().nullable(),
    location: z.string().nullable(),
    managerName: z.string().nullable(),
    managerTel: z.string().nullable(),
    managerEmail: z.string().nullable(),
    topMessage: z.string().nullable().openapi({ description: 'Receipt top message (max 20)' }),
    bottomMessage: z.string().nullable().openapi({ description: 'Receipt bottom message (max 20)' }),
    active: z.boolean(),
    deviceCount: z.number().int(),
    rraSyncedAt: z.string().datetime().nullable().openapi({ description: 'Last time the RRA branch list reported this branch (CMSR-27); null = never' }),
    rraStatusCode: z.string().nullable().openapi({ description: 'RRA branch status bhfSttsCd (01 = open)', example: '01' }),
    rraMismatch: z.boolean().openapi({ description: 'The local branch disagrees with RRA (unknown to RRA, or closed at RRA but active here)' }),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  }),
);

const companyParams = z.object({ id: z.string().uuid().openapi({ description: 'Company id' }) });
const branchParams = z.object({ id: z.string().uuid().openapi({ description: 'Branch id' }) });

documentRoute({
  method: 'get',
  path: '/api/v1/companies',
  tag,
  summary: 'List companies',
  description: "Only the caller's own company (a user belongs to one company); empty before the organisation exists.",
  access: read,
  responses: { 200: { description: "The caller's company", schema: z.object({ data: z.array(companySchema) }) } },
});

documentRoute({
  method: 'post',
  path: '/api/v1/companies',
  tag,
  summary: 'Create a company (taxpayer)',
  description:
    'First-run setup: only a user with no company yet may create one; they join it and get its own copy of the default roles. ' +
    'Address line 1 is required for the receipt header; lines 2 and 3 are optional. Audited as CREATE Company.',
  access: manage,
  body: registry.register('CreateCompanyRequest', createCompanySchema),
  responses: {
    201: { description: 'Company created', schema: companySchema },
    409: { description: 'TIN already registered (COMPANY_TIN_TAKEN), or the caller already has a company (ORGANISATION_EXISTS)' },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/companies/:id',
  tag,
  summary: 'Get a company',
  access: read,
  params: companyParams,
  responses: { 200: { description: 'The company', schema: companySchema }, 404: { description: 'COMPANY_NOT_FOUND' } },
});

documentRoute({
  method: 'put',
  path: '/api/v1/companies/:id',
  tag,
  summary: 'Update company details',
  description: 'A TIN may be added or corrected until a device is initialized (TIN_LOCKED afterwards). Audited with before/after.',
  access: manage,
  params: companyParams,
  body: registry.register('UpdateCompanyRequest', updateCompanyWithTinSchema),
  responses: { 200: { description: 'Company updated', schema: companySchema }, 404: { description: 'COMPANY_NOT_FOUND' } },
});

documentRoute({
  method: 'delete',
  path: '/api/v1/companies/:id',
  tag,
  summary: 'Delete an unused organisation',
  description: 'Only an organisation with no initialized device and no invoices; otherwise ORGANISATION_IN_USE. Its users are kept. Audited as DELETE Company.',
  access: manage,
  params: companyParams,
  responses: { 204: { description: 'Deleted' }, 404: { description: 'COMPANY_NOT_FOUND' }, 409: { description: 'ORGANISATION_IN_USE' } },
});

documentRoute({
  method: 'get',
  path: '/api/v1/companies/:id/branches',
  tag,
  summary: "List a company's branches",
  access: read,
  params: companyParams,
  responses: {
    200: { description: 'Branches sorted by bhfId', schema: z.object({ data: z.array(branchSchema) }) },
    404: { description: 'COMPANY_NOT_FOUND' },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/companies/:id/branches',
  tag,
  summary: 'Create a branch',
  description:
    'bhfId "00" is the head office and must be created first. A user with no branch yet is assigned to the new branch (first-run setup). Audited as CREATE Branch.',
  access: manage,
  params: companyParams,
  body: registry.register('CreateBranchRequest', createBranchSchema),
  responses: {
    201: { description: 'Branch created', schema: branchSchema },
    404: { description: 'COMPANY_NOT_FOUND' },
    409: { description: 'Branch ID already used in this company (BRANCH_ID_TAKEN)' },
    422: { description: 'The head-office branch must be created first (HQ_BRANCH_REQUIRED)' },
  },
});

documentRoute({
  method: 'put',
  path: '/api/v1/branches/:id',
  tag,
  summary: 'Update a branch',
  description: 'bhfId is assigned by RRA and cannot change. Branches are deactivated, never deleted. Audited with before/after.',
  access: manage,
  params: branchParams,
  body: registry.register('UpdateBranchRequest', updateBranchSchema),
  responses: {
    200: { description: 'Branch updated', schema: branchSchema },
    404: { description: 'BRANCH_NOT_FOUND' },
    422: { description: 'The head office cannot be deactivated (HQ_BRANCH_REQUIRED)' },
  },
});
