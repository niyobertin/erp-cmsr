import { z } from 'zod';
import { Decimal, money } from './money.js';
/**
 * Bill of materials (CMSR-37): qty of each component consumed per 1 unit of the parent item.
 * Raw materials and finished products can have a composition; services cannot be parents or components.
 */
/** At most 50 component lines per item. */
export const BOM_MAX_COMPONENTS = 50;
const qty = z
    .union([z.string(), z.number()])
    .transform((value) => String(value).trim())
    .pipe(z
    .string()
    .regex(/^\d{1,10}(\.\d{1,3})?$/, 'Quantity: a number with at most 3 decimals')
    .refine((value) => /[1-9]/.test(value), 'Quantity must be greater than 0'));
export const bomLineSchema = z
    .object({
    componentItemId: z.string({ required_error: 'Choose a component' }).uuid('Choose a component'),
    qty,
})
    .strict();
/** PUT /items/:id/components: the whole list (an empty list removes the composition). */
export const replaceComponentsSchema = z
    .object({
    components: z
        .array(bomLineSchema)
        .max(BOM_MAX_COMPONENTS, `At most ${BOM_MAX_COMPONENTS} components`)
        .superRefine((lines, ctx) => {
        const seen = new Set();
        lines.forEach((line, index) => {
            if (seen.has(line.componentItemId)) {
                ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, 'componentItemId'], message: 'This component is listed twice' });
            }
            seen.add(line.componentItemId);
        });
    }),
})
    .strict();
/** Σ qty × costPrice with decimal.js, rounded only at the end (AGENTS §4). */
export function bomUnitCost(lines) {
    return money(lines.reduce((sum, line) => sum.plus(new Decimal(line.qty).times(line.costPrice)), new Decimal(0)));
}
//# sourceMappingURL=bom.js.map