import { z } from 'zod';
export declare const loginSchema: z.ZodObject<{
    username: z.ZodString;
    password: z.ZodString;
    /** Keep the refresh cookie for 30 days; when false it lasts until the browser closes. */
    rememberMe: z.ZodDefault<z.ZodBoolean>;
}, "strip", z.ZodTypeAny, {
    username: string;
    password: string;
    rememberMe: boolean;
}, {
    username: string;
    password: string;
    rememberMe?: boolean | undefined;
}>;
export declare const pinSchema: z.ZodObject<{
    pin: z.ZodString;
}, "strip", z.ZodTypeAny, {
    pin: string;
}, {
    pin: string;
}>;
export declare const emailSchema: z.ZodString;
/** One-time code sent by email (account verification and password reset). */
export declare const otpCodeSchema: z.ZodString;
/** Self sign-up: creates a user without a role or branch. The organisation is created after sign-in. */
export declare const signupSchema: z.ZodObject<{
    fullName: z.ZodString;
    email: z.ZodString;
    username: z.ZodString;
    password: z.ZodString;
}, "strip", z.ZodTypeAny, {
    email: string;
    username: string;
    fullName: string;
    password: string;
}, {
    email: string;
    username: string;
    fullName: string;
    password: string;
}>;
export declare const verifyEmailSchema: z.ZodObject<{
    /** Short-lived token from the sign-up / sign-in response that names the account being verified. */
    challengeToken: z.ZodString;
    code: z.ZodString;
    rememberMe: z.ZodDefault<z.ZodBoolean>;
}, "strip", z.ZodTypeAny, {
    code: string;
    rememberMe: boolean;
    challengeToken: string;
}, {
    code: string;
    challengeToken: string;
    rememberMe?: boolean | undefined;
}>;
export declare const resendCodeSchema: z.ZodObject<{
    challengeToken: z.ZodString;
}, "strip", z.ZodTypeAny, {
    challengeToken: string;
}, {
    challengeToken: string;
}>;
export declare const forgotPasswordSchema: z.ZodObject<{
    email: z.ZodString;
}, "strip", z.ZodTypeAny, {
    email: string;
}, {
    email: string;
}>;
export declare const resetPasswordWithCodeSchema: z.ZodObject<{
    email: z.ZodString;
    code: z.ZodString;
    password: z.ZodString;
}, "strip", z.ZodTypeAny, {
    code: string;
    email: string;
    password: string;
}, {
    code: string;
    email: string;
    password: string;
}>;
/** First organisation of a self-registered user: the company plus its head-office branch name. */
export declare const createOrganisationSchema: z.ZodObject<{
    legalName: z.ZodString;
    tradeName: z.ZodString;
    addressLine1: z.ZodString;
    addressLine2: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>;
    addressLine3: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>;
    phone: z.ZodPipeline<z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>, z.ZodOptional<z.ZodString>>;
    email: z.ZodPipeline<z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>, z.ZodOptional<z.ZodString>>;
    vatRegistered: z.ZodDefault<z.ZodBoolean>;
    currency: z.ZodDefault<z.ZodString>;
} & {
    tin: z.ZodString;
} & {
    branchName: z.ZodString;
}, "strip", z.ZodTypeAny, {
    legalName: string;
    tradeName: string;
    addressLine1: string;
    vatRegistered: boolean;
    currency: string;
    tin: string;
    branchName: string;
    addressLine2?: string | undefined;
    addressLine3?: string | undefined;
    phone?: string | undefined;
    email?: string | undefined;
}, {
    legalName: string;
    tradeName: string;
    addressLine1: string;
    tin: string;
    branchName: string;
    addressLine2?: string | undefined;
    addressLine3?: string | undefined;
    phone?: string | undefined;
    email?: string | undefined;
    vatRegistered?: boolean | undefined;
    currency?: string | undefined;
}>;
export type LoginInput = z.infer<typeof loginSchema>;
export type SignupInput = z.input<typeof signupSchema>;
export type VerifyEmailInput = z.input<typeof verifyEmailSchema>;
export type ForgotPasswordInput = z.input<typeof forgotPasswordSchema>;
export type ResetPasswordWithCodeInput = z.input<typeof resetPasswordWithCodeSchema>;
export type CreateOrganisationInput = z.input<typeof createOrganisationSchema>;
export type AuthUserDto = {
    id: string;
    username: string;
    fullName: string | null;
    roleId: string | null;
    mustChangePassword: boolean;
};
/** Signed in: an access token was issued and the refresh cookie set. */
export type LoginSuccessResponse = {
    status: 'OK';
    accessToken: string;
    user: AuthUserDto;
};
/** The password was right but the email is not verified yet: a code was emailed. */
export type VerificationRequiredResponse = {
    status: 'VERIFICATION_REQUIRED';
    challengeToken: string;
    /** Masked address the code was sent to, e.g. j***@example.com */
    email: string;
    /** Seconds before another code may be requested. */
    resendAfter: number;
};
export type LoginResponse = LoginSuccessResponse | VerificationRequiredResponse;
