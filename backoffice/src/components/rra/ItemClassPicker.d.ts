import type { ItemClassDto } from '@cmsr/shared';
/** Typing pause before searching (CMSR-26). */
export declare const ITEM_CLASS_DEBOUNCE_MS = 250;
type Props = {
    /** Selected class, or null. */
    value: ItemClassDto | null;
    onChange: (value: ItemClassDto | null) => void;
    /** Restrict to one classification level. */
    level?: number;
    id?: string;
    disabled?: boolean;
    invalid?: boolean;
    'aria-label'?: string;
};
/**
 * RRA item classification picker (CMSR-26). Digits search by code prefix, words by name similarity;
 * the API is queried 250 ms after the last keystroke. Combobox + listbox pattern: arrows move,
 * Enter picks, Escape closes.
 */
export declare function ItemClassPicker({ value, onChange, level, id, disabled, invalid, ...aria }: Props): import("react").JSX.Element;
export {};
