import type { CategoryDto } from '@cmsr/shared';
export declare function useCategories(includeInactive?: boolean): import("@tanstack/react-query").UseQueryResult<CategoryDto[], Error>;
export declare const useCreateCategory: () => import("@tanstack/react-query").UseMutationResult<CategoryDto, Error, {
    name: string;
    parentId: string | null;
}, unknown>;
export declare const useUpdateCategory: () => import("@tanstack/react-query").UseMutationResult<CategoryDto, Error, {
    id: string;
    name: string;
    parentId: string | null;
}, unknown>;
export declare const useSetCategoryActive: () => import("@tanstack/react-query").UseMutationResult<CategoryDto, Error, {
    id: string;
    active: boolean;
}, unknown>;
