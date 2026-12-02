import { z } from 'zod';
/** Item categories (CMSR-36): a tree per company, used to file items and filter lists and reports. */
export declare const CATEGORY_NAME_MAX = 100;
/** POST /categories. parentId null or absent = top level. */
export declare const createCategorySchema: z.ZodObject<{
    name: z.ZodString;
    parentId: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodString>>, string | null | undefined, unknown>;
}, "strict", z.ZodTypeAny, {
    name: string;
    parentId?: string | null | undefined;
}, {
    name: string;
    parentId?: unknown;
}>;
export type CreateCategory = z.output<typeof createCategorySchema>;
/** PUT /categories/:id: rename and/or move (parentId null = top level). */
export declare const updateCategorySchema: z.ZodObject<{
    name: z.ZodString;
    parentId: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodString>>, string | null | undefined, unknown>;
}, "strict", z.ZodTypeAny, {
    name: string;
    parentId?: string | null | undefined;
}, {
    name: string;
    parentId?: unknown;
}>;
export type UpdateCategory = z.output<typeof updateCategorySchema>;
export declare const setCategoryActiveSchema: z.ZodObject<{
    active: z.ZodBoolean;
}, "strict", z.ZodTypeAny, {
    active: boolean;
}, {
    active: boolean;
}>;
export declare const listCategoriesQuerySchema: z.ZodObject<{
    includeInactive: z.ZodEffects<z.ZodOptional<z.ZodEnum<["true", "false"]>>, boolean, "true" | "false" | undefined>;
}, "strip", z.ZodTypeAny, {
    includeInactive: boolean;
}, {
    includeInactive?: "true" | "false" | undefined;
}>;
export type ListCategoriesQuery = z.output<typeof listCategoriesQuerySchema>;
export type CategoryDto = {
    id: string;
    name: string;
    parentId: string | null;
    active: boolean;
    /** Items filed directly in this category. */
    itemCount: number;
    children: CategoryDto[];
};
/** Flattens a tree depth-first with the depth, for selects ("Drinks › Sodas"). */
export declare function flattenCategories(tree: CategoryDto[], depth?: number, path?: string[]): {
    id: string;
    name: string;
    label: string;
    depth: number;
    active: boolean;
}[];
