import type { CustomerDto } from '@cmsr/shared';
export type CustomerPickerHandle = {
    open: () => void;
};
/**
 * Customer dropdown of the till (CMSR-49): search by name, TIN, mobile or customer no.; "Walk-in" clears
 * the customer. When nobody matches, "New customer" opens the customer drawer (with the RRA TIN check)
 * and the saved customer is selected at once. F4 opens it.
 */
export declare const CustomerPicker: import("react").ForwardRefExoticComponent<{
    value: CustomerDto | null;
    onChange: (customer: CustomerDto | null) => void;
} & import("react").RefAttributes<CustomerPickerHandle>>;
