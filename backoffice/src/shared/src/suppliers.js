import { z } from 'zod';
import { TIN_PATTERN } from './customers.js';
import { PERMISSIONS } from './permissions.js';
/**
 * Supplier master and supplier → item mapping (CMSR-41). Once a supplier's item code (spplrItemCd /
 * bcncItemCd on RRA purchase lines) is mapped to one of our items, later RRA purchases from that
 * supplier map that line automatically (RRA purchase inbox, step 46).
 */
/** purchases.manage writes suppliers and their item mappings. */
export const SUPPLIER_WRITE_PERMISSIONS = [PERMISSIONS.PURCHASES_MANAGE];
/** Who reads suppliers: buyers, reports and the read-only Auditor. */
export const SUPPLIER_READ_PERMISSIONS = [PERMISSIONS.PURCHASES_MANAGE, PERMISSIONS.REPORTS_ALL, PERMISSIONS.AUDIT_VIEW];
const blank = (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value);
const optionalText = (max) => z.preprocess(blank, z.string().trim().max(max, `At most ${max} characters`).optional());
const supplierFields = {
    tin: z.preprocess(blank, z.string().trim().regex(TIN_PATTERN, 'A TIN has 9 digits').optional()),
    name: z
        .string({ required_error: 'Enter the supplier name' })
        .trim()
        .min(1, 'Enter the supplier name')
        .max(200, 'At most 200 characters'),
    phone: z.preprocess(blank, z
        .string()
        .trim()
        .regex(/^\+?[0-9 ]{7,20}$/, 'Use digits only, e.g. 0788123456')
        .optional()),
    email: z.preprocess(blank, z.string().trim().max(100, 'At most 100 characters').email('Enter a valid email').optional()),
    address: optionalText(300),
    paymentTermDays: z.preprocess((value) => (value === '' || value === undefined || value === null ? 0 : value), z.coerce.number().int('Whole days only').min(0, 'Payment terms cannot be negative').max(3650, 'At most 3650 days')),
};
export const createSupplierSchema = z.object(supplierFields).strict();
/** PUT /suppliers/:id: the full supplier. */
export const updateSupplierSchema = createSupplierSchema;
export const setSupplierActiveSchema = z.object({ active: z.boolean() }).strict();
const booleanQuery = z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true'));
export const listSuppliersQuerySchema = z.object({
    /** Name (contains) or the start of the TIN or phone number. */
    q: z.preprocess(blank, z.string().trim().max(100).optional()),
    active: booleanQuery,
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
/** The supplier's own item code as it arrives on RRA purchase lines (itemCd up to 20 characters). */
export const supplierItemCdSchema = z
    .string({ required_error: 'Enter the supplier item code' })
    .trim()
    .min(1, 'Enter the supplier item code')
    .max(20, 'At most 20 characters');
/** POST /suppliers/:id/item-maps: map (or re-map) one supplier item code to one of our items. */
export const upsertSupplierItemMapSchema = z
    .object({ supplierItemCd: supplierItemCdSchema, itemId: z.string({ required_error: 'Choose our item' }).uuid('Choose our item') })
    .strict();
//# sourceMappingURL=suppliers.js.map