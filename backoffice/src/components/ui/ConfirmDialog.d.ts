import type { ReactNode } from 'react';
/**
 * Confirmation modal for anything that deletes, removes or switches something off.
 * `const confirm = useConfirm(); if (!(await confirm({...}))) return;`
 */
export declare function ConfirmProvider({ children }: {
    children: ReactNode;
}): import("react").JSX.Element;
