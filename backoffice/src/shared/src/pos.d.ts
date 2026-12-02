import type { ProductType } from './items.js';
/** The till's start-up data (CMSR-49): one request, cached by the service worker, ETag / 304. */
export declare const POS_PERMISSIONS: readonly ["sales.create"];
export type PosItemDto = {
    id: string;
    itemCd: string;
    name: string;
    barcode: string | null;
    categoryId: string | null;
    itemTyCd: ProductType;
    taxTyCd: string;
    /** VAT-inclusive prices, 2-decimal strings; price levels used by price groups 1–5. */
    defaultPrice: string;
    priceL1: string | null;
    priceL2: string | null;
    priceL3: string | null;
    priceL4: string | null;
    priceL5: string | null;
    /** Stock on hand in the branch (3 decimals); null for services (no stock). */
    availableQty: string | null;
};
export type PosBootstrapDto = {
    /** Kigali time the data was built (for the "catalogue as of" hint). */
    generatedAt: string;
    company: {
        tradeName: string;
        tin: string;
    };
    branch: {
        id: string;
        name: string;
        bhfId: string;
        topMessage: string | null;
        bottomMessage: string | null;
    };
    cashier: {
        id: string;
        username: string;
        fullName: string | null;
    };
    items: PosItemDto[];
    categories: {
        id: string;
        name: string;
        parentId: string | null;
    }[];
    /** RRA payment types, code class 07. */
    paymentMethods: {
        cd: string;
        name: string;
    }[];
    taxRates: {
        code: string;
        rate: string;
    }[];
    settings: {
        receiptWidth: number;
        maxLineDiscountPct: number;
        requireMobileWithoutTin: boolean;
    };
    /** sales.discount.override: any discount and price changes. */
    canOverridePrice: boolean;
};
