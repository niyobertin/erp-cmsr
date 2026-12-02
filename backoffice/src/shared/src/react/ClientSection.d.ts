import { type ApiClient } from '../api-client.js';
import type { CustomerDto } from '../customers.js';
import type { SaleClientIssue } from '../sales.js';
export type ClientSectionValue = {
    customer: CustomerDto | null;
    custTin: string;
    custName: string;
    custMobile: string;
    purchaseCode: string;
};
export declare const EMPTY_CLIENT: ClientSectionValue;
type Field = SaleClientIssue['field'];
/** The sale body fields of a ClientSection value (customerId + typed overrides). */
export declare function clientSectionToSale(value: ClientSectionValue): {
    customerId: string | undefined;
    custTin: string | undefined;
    custName: string | undefined;
    custMobile: string | undefined;
    purchaseCode: string | undefined;
};
/**
 * Buyer identification on a sale (CMSR-39), shared by the POS and the back-office invoice form:
 * customer picker (search by TIN, mobile or name), TIN with "Check with RRA", buyer name, purchase
 * code (shown and required when there is a TIN: the 6-character code RRA sent the buyer) and mobile.
 * Errors come from validateSaleClient() or the API (saleClientErrorField maps 881–884 to fields).
 */
export declare function ClientSection({ value, onChange, api, errors, requireMobile, disabled, }: {
    value: ClientSectionValue;
    onChange: (next: ClientSectionValue) => void;
    api: Pick<ApiClient, 'get'>;
    errors?: Partial<Record<Field, string>>;
    requireMobile?: boolean;
    disabled?: boolean;
}): import("react").JSX.Element;
export {};
