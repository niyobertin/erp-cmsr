import { z } from 'zod';
import { Decimal } from './money.js';
/**
 * Bill of materials (CMSR-37): qty of each component consumed per 1 unit of the parent item.
 * Raw materials and finished products can have a composition; services cannot be parents or components.
 */
/** At most 50 component lines per item. */
export declare const BOM_MAX_COMPONENTS = 50;
export declare const bomLineSchema: z.ZodObject<{
    componentItemId: z.ZodString;
    qty: z.ZodPipeline<z.ZodEffects<z.ZodUnion<[z.ZodString, z.ZodNumber]>, string, string | number>, z.ZodEffects<z.ZodString, string, string>>;
}, "strict", z.ZodTypeAny, {
    componentItemId: string;
    qty: string;
}, {
    componentItemId: string;
    qty: string | number;
}>;
/** PUT /items/:id/components: the whole list (an empty list removes the composition). */
export declare const replaceComponentsSchema: z.ZodObject<{
    components: z.ZodEffects<z.ZodArray<z.ZodObject<{
        componentItemId: z.ZodString;
        qty: z.ZodPipeline<z.ZodEffects<z.ZodUnion<[z.ZodString, z.ZodNumber]>, string, string | number>, z.ZodEffects<z.ZodString, string, string>>;
    }, "strict", z.ZodTypeAny, {
        componentItemId: string;
        qty: string;
    }, {
        componentItemId: string;
        qty: string | number;
    }>, "many">, {
        componentItemId: string;
        qty: string;
    }[], {
        componentItemId: string;
        qty: string | number;
    }[]>;
}, "strict", z.ZodTypeAny, {
    components: {
        componentItemId: string;
        qty: string;
    }[];
}, {
    components: {
        componentItemId: string;
        qty: string | number;
    }[];
}>;
export type ReplaceComponentsInput = z.input<typeof replaceComponentsSchema>;
export type ReplaceComponents = z.output<typeof replaceComponentsSchema>;
export type BomLineDto = {
    componentItemId: string;
    itemCd: string;
    name: string;
    qtyUnitCd: string;
    active: boolean;
    /** Per 1 unit of the parent, 3 decimals. */
    qty: string;
    costPrice: string;
    /** qty × costPrice, 2 decimals. */
    lineCost: string;
};
/** GET /items/:id/components and GET /items/:id/bom-cost. */
export type BomDto = {
    parentItemId: string;
    components: BomLineDto[];
    /** Σ qty × component costPrice, rounded half up to 2 decimals at the end. */
    unitCost: string;
};
/** Σ qty × costPrice with decimal.js, rounded only at the end (AGENTS §4). */
export declare function bomUnitCost(lines: {
    qty: Decimal.Value;
    costPrice: Decimal.Value;
}[]): Decimal;
