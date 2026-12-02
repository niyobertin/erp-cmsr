import type { ReactNode } from 'react';
/**
 * App-wide toast notifications. Every confirmation that something happened ("User saved",
 * "Code sent") goes through `useToast()`, not an inline banner. Form validation errors stay next to
 * their fields.
 */
export declare function ToastProvider({ children }: {
    children: ReactNode;
}): import("react").JSX.Element;
