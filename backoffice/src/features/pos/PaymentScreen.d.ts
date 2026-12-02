import { Decimal } from '@cmsr/shared';
export type PaymentRow = {
    methodCd: string;
    amount: string;
    reference: string;
};
/**
 * Payment screen (CMSR-49): methods from RRA code class 07, cash tendered and change. Built as a list
 * of rows so split payments (step 41) only add rows; the API already accepts several.
 */
export declare function PaymentScreen({ total, methods, paying, error, blockedReason, onPay, onClose, }: {
    total: Decimal;
    methods: {
        cd: string;
        name: string;
    }[];
    paying: boolean;
    error: unknown;
    blockedReason: string | null;
    onPay: (payments: PaymentRow[]) => void;
    onClose: () => void;
}): import("react").JSX.Element;
