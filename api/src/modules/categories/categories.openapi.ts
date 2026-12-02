import {
  ITEM_MANAGE_PERMISSIONS,
  ITEM_READ_PERMISSIONS,
  createCategorySchema,
  listCategoriesQuerySchema,
  setCategoryActiveSchema,
  updateCategorySchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const tag = 'Categories';
const categorySchema = registry.register(
  'Category',
  z.object({
    id: z.string().uuid(),
    name: z.string().openapi({ example: 'Soft drinks' }),
    parentId: z.string().uuid().nullable().openapi({ description: 'null = top level' }),
    active: z.boolean(),
    itemCount: z.number().int().openapi({ description: 'Items filed directly in this category' }),
    children: z
      .array(z.object({}).passthrough())
      .openapi({ description: 'Subcategories, each with this same shape (recursive)' }),
  }),
);
const params = z.object({ id: z.string().uuid().openapi({ description: 'Category id' }) });
const notFound = { description: 'CATEGORY_NOT_FOUND' };

documentRoute({
  method: 'get',
  path: '/api/v1/categories',
  tag,
  summary: 'Category tree',
  description: 'The company\'s categories as a tree, children sorted by name. Inactive ones only with `includeInactive=true`.',
  access: ITEM_READ_PERMISSIONS,
  query: listCategoriesQuerySchema,
  responses: { 200: { description: 'Top-level categories with their children', schema: z.object({ data: z.array(categorySchema) }) } },
});

documentRoute({
  method: 'post',
  path: '/api/v1/categories',
  tag,
  summary: 'Create a category',
  description: 'Audited. Names are unique among siblings (case-insensitive).',
  access: ITEM_MANAGE_PERMISSIONS,
  body: registry.register('CreateCategoryRequest', createCategorySchema),
  responses: {
    201: { description: 'Category created', schema: categorySchema },
    409: { description: 'CATEGORY_NAME_TAKEN' },
    422: { description: 'CATEGORY_PARENT_INVALID or CATEGORY_PARENT_INACTIVE' },
  },
});

documentRoute({
  method: 'put',
  path: '/api/v1/categories/:id',
  tag,
  summary: 'Rename or move a category',
  description: 'Moving a category under itself or one of its subcategories answers 409 CATEGORY_CYCLE. Audited.',
  access: ITEM_MANAGE_PERMISSIONS,
  params,
  body: registry.register('UpdateCategoryRequest', updateCategorySchema),
  responses: {
    200: { description: 'Category updated', schema: categorySchema },
    404: notFound,
    409: { description: 'CATEGORY_CYCLE or CATEGORY_NAME_TAKEN' },
    422: { description: 'CATEGORY_PARENT_INVALID or CATEGORY_PARENT_INACTIVE' },
  },
});

documentRoute({
  method: 'patch',
  path: '/api/v1/categories/:id/active',
  tag,
  summary: 'Deactivate or reactivate a category',
  description: 'Categories are never deleted. A category with active subcategories cannot be deactivated. Audited.',
  access: ITEM_MANAGE_PERMISSIONS,
  params,
  body: registry.register('SetCategoryActiveRequest', setCategoryActiveSchema),
  responses: {
    200: { description: 'Category updated', schema: categorySchema },
    404: notFound,
    409: { description: 'CATEGORY_HAS_ACTIVE_CHILDREN' },
  },
});
