import type { ReactNode } from 'react';
/** Click-to-open panel anchored to its trigger; closes on outside click or Escape. */
export declare function Popover({ trigger, children, align, className, }: {
    trigger: (props: {
        open: boolean;
        toggle: () => void;
    }) => ReactNode;
    children: (close: () => void) => ReactNode;
    align?: 'left' | 'right';
    className?: string;
}): import("react").JSX.Element;
/**
 * Modal dialog with enter/exit animations (backdrop fades, panel scales up from slightly below).
 * Users who prefer reduced motion get no animation (motion-safe:). While closing, the last content
 * stays on screen so the exit animation can play even if the parent already cleared its data.
 */
export declare function Dialog({ open, onClose, title, children, className, }: {
    open: boolean;
    onClose: () => void;
    title?: string;
    children: ReactNode;
    className?: string;
}): import("react").ReactPortal | null;
