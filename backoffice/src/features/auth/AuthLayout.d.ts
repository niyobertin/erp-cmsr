import type { InputHTMLAttributes, ReactNode } from 'react';
/** Hero on the left, a card on the right: the frame of every signed-out screen. */
export declare function AuthLayout({ title, subtitle, children, wide, }: {
    title: ReactNode;
    subtitle?: ReactNode;
    children: ReactNode;
    wide?: boolean;
}): import("react").JSX.Element;
/** Label with an icon above a large input, as on the sign-in card. */
export declare function AuthField({ id, label, icon, error, hint, children, }: {
    id: string;
    label: string;
    icon?: ReactNode;
    error?: string;
    hint?: string;
    children: ReactNode;
}): import("react").JSX.Element;
/** Password input with a show/hide toggle. */
export declare const PasswordInput: import("react").ForwardRefExoticComponent<InputHTMLAttributes<HTMLInputElement> & import("react").RefAttributes<HTMLInputElement>>;
export declare function AuthError({ children }: {
    children: ReactNode;
}): import("react").JSX.Element;
