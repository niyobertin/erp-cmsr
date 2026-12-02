import type { ButtonHTMLAttributes, ReactNode } from 'react';
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dangerSolid';
type Size = 'sm' | 'md' | 'lg';
type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: Variant;
    size?: Size;
    icon?: ReactNode;
};
export declare function Button({ variant, size, icon, className, children, type, ...rest }: Props): import("react").JSX.Element;
/** Square icon-only button with an accessible label. */
export declare function IconButton({ label, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & {
    label: string;
}): import("react").JSX.Element;
export {};
