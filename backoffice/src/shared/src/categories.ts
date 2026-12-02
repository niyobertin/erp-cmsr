import { z } from 'zod';

/** Item categories (CMSR-36): a tree per company, used to file items and filter lists and reports. */

export const CATEGORY_NAME_MAX = 100;

const name = z
  .string({ required_error: 'Enter the category name' })
  .trim()
  .min(1, 'Enter the category name')
  .max(CATEGORY_NAME_MAX, `At most ${CATEGORY_NAME_MAX} characters`);
const parentId = z.preprocess(
  (value) => (value === '' ? null : value),
  z.string().uuid().nullable().optional(),
);

/** POST /categories. parentId null or absent = top level. */
export const createCategorySchema = z.object({ name, parentId }).strict();
export type CreateCategory = z.output<typeof createCategorySchema>;

/** PUT /categories/:id: rename and/or move (parentId null = top level). */
export const updateCategorySchema = z.object({ name, parentId }).strict();
export type UpdateCategory = z.output<typeof updateCategorySchema>;

export const setCategoryActiveSchema = z.object({ active: z.boolean() }).strict();

export const listCategoriesQuerySchema = z.object({
  includeInactive: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});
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
export function flattenCategories(
  tree: CategoryDto[],
  depth = 0,
  path: string[] = [],
): { id: string; name: string; label: string; depth: number; active: boolean }[] {
  return tree.flatMap((node) => [
    { id: node.id, name: node.name, label: [...path, node.name].join(' › '), depth, active: node.active },
    ...flattenCategories(node.children, depth + 1, [...path, node.name]),
  ]);
}
