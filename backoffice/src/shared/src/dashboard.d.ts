import { z } from 'zod';
/** GET /api/v1/dashboard/summary query. Dates are Kigali calendar days, both inclusive; default is this month. */
export declare const dashboardQuerySchema: z.ZodEffects<z.ZodEffects<z.ZodObject<{
    from: z.ZodOptional<z.ZodString>;
    to: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    from?: string | undefined;
    to?: string | undefined;
}, {
    from?: string | undefined;
    to?: string | undefined;
}>, {
    from?: string | undefined;
    to?: string | undefined;
}, {
    from?: string | undefined;
    to?: string | undefined;
}>, {
    from?: string | undefined;
    to?: string | undefined;
}, {
    from?: string | undefined;
    to?: string | undefined;
}>;
export type DashboardQuery = z.infer<typeof dashboardQuerySchema>;
/** Money is a string with 2 decimals (never a float). changePct is vs the previous period of the same length, null when that was 0. */
export type DashboardKpi = {
    amount: string;
    changePct: string | null;
};
export type DashboardTransactionType = 'SALE' | 'PURCHASE' | 'EXPENSE';
export type DashboardSummaryDto = {
    period: {
        from: string;
        to: string;
    };
    kpis: {
        sales: DashboardKpi;
        purchases: DashboardKpi;
        grossProfit: DashboardKpi;
        expenses: DashboardKpi;
    };
    /** One point per day of the period. */
    performance: {
        date: string;
        sales: string;
        purchases: string;
    }[];
    cash: {
        total: string;
        cashOnHand: string;
        bank: string;
    };
    inventory: {
        totalItems: number;
        lowStock: number;
        outOfStock: number;
        stockValue: string;
    };
    recentTransactions: {
        id: string;
        type: DashboardTransactionType;
        reference: string;
        description: string;
        amount: string;
        at: string;
    }[];
};
