import { type CreatedSaleDto } from '@cmsr/shared';
import type { PaymentRow } from './PaymentScreen.js';
/**
 * "Payment successful!" after a signed sale (layout of the supplied mockup, our colours): a centred card
 * with the details of the sale, the change to give back, Print receipt (direct print), Download invoice
 * (PDF from the API) and New sale (Enter). The receipt itself, exactly as journaled, opens on demand.
 */
export declare function ReceiptScreen({ sale, payments, methods, cashier, onNewSale, trainingMode, }: {
    sale: CreatedSaleDto;
    payments: PaymentRow[];
    methods: {
        cd: string;
        name: string;
    }[];
    cashier?: string | null;
    onNewSale: () => void;
    trainingMode?: boolean;
}): import("react").JSX.Element;
