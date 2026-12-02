import type { ReactNode } from 'react';
/** Label + control + error/hint, the one layout for every form field. */
export declare function Field({ label, required, error, hint, className, children, }: {
    label: string;
    required?: boolean;
    error?: string;
    hint?: string;
    className?: string;
    children: ReactNode;
}): import("react").JSX.Element;
/** Read-only label/value pair for detail cards. */
export declare function Detail({ label, value, mono, }: {
    label: string;
    value: ReactNode;
    mono?: boolean;
}): import("react").JSX.Element;
