import { type ReactNode } from 'react';
/**
 * Text that shrinks until it fits its box (no clipping, no wrapping). Used for totals: any amount,
 * e.g. RWF 99,999,999,999.99 (RRA #19), always shows in full.
 */
export declare function FitText({ children, max, min, className, testId }: {
    children: ReactNode;
    max?: number;
    min?: number;
    className?: string;
    testId?: string;
}): import("react").JSX.Element;
