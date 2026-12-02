import type { ReactNode } from 'react';
export type SelectOption = {
    value: string;
    label: string;
    /** Second line under the label (e.g. company of a branch); also searched. */
    description?: string;
    disabled?: boolean;
    /** Short tag shown on the right, e.g. "Soon". */
    tag?: string;
};
type Props = {
    value: string;
    onChange: (value: string) => void;
    options: SelectOption[];
    placeholder?: string;
    searchPlaceholder?: string;
    /** Accessible name when no visible <label> wraps the control. */
    'aria-label'?: string;
    id?: string;
    disabled?: boolean;
    invalid?: boolean;
    /** Icon shown before the selected label. */
    icon?: ReactNode;
    onBlur?: () => void;
    className?: string;
    /** Classes for the trigger; defaults to the form-field look. */
    triggerClassName?: string;
};
/**
 * Searchable dropdown used instead of the native <select> everywhere in the back office.
 * Combobox + listbox pattern: the trigger opens a popup with a search box; arrows move, Enter picks,
 * Escape closes. The popup is portaled to <body> so dialogs and scroll areas never clip it.
 */
export declare function SearchSelect({ value, onChange, options, placeholder, searchPlaceholder, id, disabled, invalid, icon, onBlur, className, triggerClassName, ...aria }: Props): import("react").JSX.Element;
export {};
