import { z } from 'zod';
import { createCompanySchema } from './organisation.js';
import { passwordSchema, usernameSchema } from './users.js';

export const loginSchema = z.object({
  username: z.string().trim().min(1, 'Enter your username'),
  password: z.string().min(1, 'Enter your password'),
  /** Keep the refresh cookie for 30 days; when false it lasts until the browser closes. */
  rememberMe: z.boolean().default(true),
});
export const pinSchema = z.object({ pin: z.string().regex(/^\d{4,6}$/, 'PIN must be 4-6 digits') });

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'Enter your email address')
  .max(100)
  .email('Enter a valid email address');

/** One-time code sent by email (account verification and password reset). */
export const otpCodeSchema = z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code');

/** Self sign-up: creates a user without a role or branch. The organisation is created after sign-in. */
export const signupSchema = z.object({
  fullName: z.string().trim().min(1, 'Enter your full name').max(100),
  email: emailSchema,
  username: usernameSchema,
  password: passwordSchema,
});

export const verifyEmailSchema = z.object({
  /** Short-lived token from the sign-up / sign-in response that names the account being verified. */
  challengeToken: z.string().min(1),
  code: otpCodeSchema,
  rememberMe: z.boolean().default(true),
});

export const resendCodeSchema = z.object({ challengeToken: z.string().min(1) });

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordWithCodeSchema = z.object({
  email: emailSchema,
  code: otpCodeSchema,
  password: passwordSchema,
});

/** First organisation of a self-registered user: the company plus its head-office branch name. */
export const createOrganisationSchema = createCompanySchema.extend({
  branchName: z.string().trim().min(1, 'Branch name is required').max(60, 'At most 60 characters'),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type SignupInput = z.input<typeof signupSchema>;
export type VerifyEmailInput = z.input<typeof verifyEmailSchema>;
export type ForgotPasswordInput = z.input<typeof forgotPasswordSchema>;
export type ResetPasswordWithCodeInput = z.input<typeof resetPasswordWithCodeSchema>;
export type CreateOrganisationInput = z.input<typeof createOrganisationSchema>;

export type AuthUserDto = { id: string; username: string; fullName: string | null; roleId: string | null; mustChangePassword: boolean };

/** Signed in: an access token was issued and the refresh cookie set. */
export type LoginSuccessResponse = { status: 'OK'; accessToken: string; user: AuthUserDto };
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
