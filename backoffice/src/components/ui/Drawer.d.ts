import { type ReactNode } from 'react';
/**
 * Side panel that slides in from the right, for forms and detail views. Confirmations stay in
 * `Dialog`. Same props as Dialog so a screen can switch with one import. The header stays put and
 * the body scrolls; a footer marked `drawer-footer` sticks to the bottom (see index.css). Escape and
 * a click on the backdrop close it; reduced-motion users get no animation (motion-safe:).
 */
export declare function Drawer({ open, onClose, title, children, className, }: {
    open: boolean;
    onClose: () => void;
    title?: string;
    children: ReactNode;
    className?: string;
}): import("react").ReactPortal | null;
