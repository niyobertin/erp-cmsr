import { type VerificationRequiredResponse } from '@cmsr/shared';
/** Passed in the router state by the sign-up and sign-in screens. */
export type VerifyState = VerificationRequiredResponse & {
    rememberMe: boolean;
};
export declare function VerifyEmailPage(): import("react").JSX.Element;
