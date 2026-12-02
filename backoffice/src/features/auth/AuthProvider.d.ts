import type { ReactNode } from 'react';
/** Restores the session from the refresh cookie, loads /auth/me and provides permissions to <Can>. */
export declare function AuthProvider({ children }: {
    children: ReactNode;
}): import("react").JSX.Element;
