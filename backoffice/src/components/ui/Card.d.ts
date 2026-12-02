import type { ReactNode } from 'react';
export declare function Card({ className, children }: {
    className?: string;
    children: ReactNode;
}): import("react").JSX.Element;
type Tone = 'blue' | 'green' | 'violet' | 'amber' | 'slate';
/** Rounded tinted square holding an icon. */
export declare function IconTile({ tone, size, children, }: {
    tone?: Tone;
    size?: 'sm' | 'md' | 'lg';
    children: ReactNode;
}): import("react").JSX.Element;
export declare function StatCard({ icon, tone, value, label, }: {
    icon: ReactNode;
    tone: Tone;
    value: ReactNode;
    label: string;
}): import("react").JSX.Element;
export declare function PageHeader({ icon, title, description, actions, }: {
    icon: ReactNode;
    title: string;
    description?: string;
    actions?: ReactNode;
}): import("react").JSX.Element;
export declare function Badge({ tone, children, }: {
    tone?: 'blue' | 'green' | 'slate' | 'amber' | 'red';
    children: ReactNode;
}): import("react").JSX.Element;
export declare function LoadingState({ label }: {
    label?: string;
}): import("react").JSX.Element;
export declare function EmptyState({ message }: {
    message: string;
}): import("react").JSX.Element;
export declare function ErrorState({ message, onRetry, }: {
    message?: string;
    onRetry?: () => void;
}): import("react").JSX.Element;
export {};
