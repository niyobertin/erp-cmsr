import { type CustomerDto } from '@cmsr/shared';
import { type TaxpayerCheck } from './taxpayerCheck.js';
export declare function TaxpayerResult({ check }: {
    check: TaxpayerCheck;
}): import("react").JSX.Element;
/**
 * Create and edit form for a customer (CMSR-38). "Check with RRA" looks the TIN up
 * (/customers/selectCustomer) and fills the name and address; a discarded or unknown TIN shows an
 * error. The API checks the TIN again on save, so an unchecked TIN cannot slip through.
 */
export declare function CustomerFormDialog({ open, customer, onClose, onSaved, }: {
    open: boolean;
    customer: CustomerDto | null;
    onClose: () => void;
    onSaved: (customer: CustomerDto, created: boolean) => void;
}): import("react").JSX.Element;
