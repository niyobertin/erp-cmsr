import {
  changePasswordSchema,
  createOrganisationSchema,
  forgotPasswordSchema,
  loginSchema,
  overrideRequestSchema,
  pinSchema,
  resendCodeSchema,
  resetPasswordWithCodeSchema,
  signupSchema,
  verifyEmailSchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../lib/openapi/registry.js';

const accessTokenSchema = registry.register('AccessToken', z.object({ accessToken: z.string().openapi({ description: 'JWT, valid 15 minutes' }) }));

const authUserSchema = z.object({
  id: z.string().uuid(),
  username: z.string(),
  fullName: z.string().nullable(),
  roleId: z.string().uuid().nullable(),
  mustChangePassword: z.boolean().openapi({ description: 'Ask for a new password before anything else (POST /auth/password/change)' }),
});

const loginSuccessSchema = registry.register(
  'LoginSuccess',
  z.object({ status: z.literal('OK'), accessToken: z.string(), user: authUserSchema }),
);

const verificationRequiredSchema = registry.register(
  'VerificationRequired',
  z.object({
    status: z.literal('VERIFICATION_REQUIRED'),
    challengeToken: z.string().openapi({ description: 'Send back with the code to /auth/verify-email. Valid 30 minutes.' }),
    email: z.string().openapi({ example: 'j***@example.com', description: 'Masked address the code was sent to' }),
    resendAfter: z.number().int().openapi({ description: 'Seconds before another code may be requested' }),
  }),
);

const loginResponseSchema = registry.register('LoginResponse', z.union([loginSuccessSchema, verificationRequiredSchema]));
const messageSchema = z.object({ message: z.string() });

export const currentUserSchema = registry.register(
  'CurrentUser',
  z.object({
    id: z.string().uuid(),
    username: z.string(),
    fullName: z.string().nullable(),
    roleId: z.string().uuid().nullable(),
    roleName: z.string().nullable().openapi({ example: 'Cashier' }),
    permissions: z.array(z.string()).openapi({ example: ['sales.create', 'sales.copy'] }),
    branchIds: z.array(z.string().uuid()),
    branches: z
      .array(z.object({ id: z.string().uuid(), name: z.string().nullable(), bhfId: z.string().nullable().openapi({ example: '00' }) }))
      .openapi({ description: 'Assigned branches with names; name/bhfId are null when the branch is not set up yet' }),
    activeBranchId: z.string().openapi({ description: 'Empty string when the user has no branch' }),
    mustChangePassword: z.boolean().openapi({ description: 'An administrator reset the password: ask for a new one first' }),
  }),
);

const tag = 'Auth';

documentRoute({
  method: 'post',
  path: '/api/v1/auth/login',
  tag,
  summary: 'Sign in with username and password',
  description:
    'Returns an access token and sets the `refreshToken` httpOnly cookie (`status: "OK"`). With `rememberMe: false` the cookie lasts only until the browser closes. Five wrong passwords lock the account for 15 minutes. A self-registered account whose email is not verified yet gets `status: "VERIFICATION_REQUIRED"` instead: a 6-digit code is emailed and no token is issued until /auth/verify-email succeeds.',
  access: 'public',
  body: registry.register('LoginRequest', loginSchema),
  responses: {
    200: { description: 'Signed in', schema: loginResponseSchema },
    401: { description: 'Wrong credentials (CREDENTIALS_INVALID) or disabled account (ACCOUNT_DISABLED)' },
    423: { description: 'Account locked (ACCOUNT_LOCKED)' },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/auth/refresh',
  tag,
  summary: 'Exchange the refresh cookie for a new access token',
  description: 'Rotates the refresh token. Presenting an already-used token revokes the whole token family (theft detection).',
  access: 'refresh-cookie',
  responses: {
    200: { description: 'New access token; a new refresh cookie is set', schema: accessTokenSchema },
    401: { description: 'Missing, invalid, reused or expired refresh token, or inactive user' },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/auth/logout',
  tag,
  summary: 'Sign out',
  description: 'Revokes the refresh token family from the cookie (if any) and clears the cookie. Always succeeds.',
  access: 'public',
  responses: { 200: { description: 'Signed out', schema: z.object({ message: z.string() }) } },
});

documentRoute({
  method: 'post',
  path: '/api/v1/auth/password/change',
  tag,
  summary: 'Change your own password',
  description: 'Clears mustChangePassword (set by an administrator reset) and queues the new hash for RRA (/branches/saveBrancheUsers). A wrong current password counts towards the lockout.',
  access: 'authenticated',
  body: registry.register('ChangePasswordRequest', changePasswordSchema),
  responses: {
    200: { description: 'Password changed', schema: messageSchema },
    400: { description: 'Wrong current password or weak new password (VALIDATION_ERROR)' },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/auth/pin-unlock',
  tag,
  summary: 'Unlock the POS with the user PIN',
  description: 'For an already signed-in user; wrong PINs count towards the lockout.',
  access: 'authenticated',
  body: registry.register('PinUnlockRequest', pinSchema),
  responses: {
    200: { description: 'New access token', schema: accessTokenSchema },
    401: { description: 'Invalid PIN (PIN_INVALID) or token' },
    422: { description: 'No PIN set for this user (PIN_NOT_SET)' },
    423: { description: 'Account locked (ACCOUNT_LOCKED)' },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/auth/override',
  tag,
  summary: 'Manager override for a credit sale above the limit',
  description:
    'The signed-in seller sends a manager\'s username and POS PIN with a reason. The answer is a single-use token that expires after 5 minutes: send it as overrideToken on the credit sale. Wrong PINs count towards the manager\'s lockout. Audited as CREATE SalesOverride (with the reason), and again when the token is used.',
  access: 'authenticated',
  body: registry.register('OverrideRequest', overrideRequestSchema),
  responses: {
    200: {
      description: 'Override token',
      schema: registry.register(
        'OverrideToken',
        z.object({ overrideToken: z.string(), expiresAt: z.string().datetime(), managerName: z.string() }),
      ),
    },
    401: { description: 'MANAGER_CREDENTIALS_INVALID (unknown manager or wrong PIN)' },
    403: { description: 'MANAGER_NOT_ALLOWED: the manager lacks sales.discount.override' },
    404: { description: 'CUSTOMER_NOT_FOUND' },
    423: { description: 'ACCOUNT_LOCKED' },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/auth/me',
  tag,
  summary: 'Current user, role permissions and branches',
  access: 'authenticated',
  responses: { 200: { description: 'The signed-in user', schema: currentUserSchema } },
});

documentRoute({
  method: 'post',
  path: '/api/v1/auth/signup',
  tag,
  summary: 'Create an account (self sign-up)',
  description:
    'Creates a user with no role and no branch, and emails a 6-digit verification code (valid 10 minutes). After verifying, the user signs in and creates their organisation with POST /auth/organisation.',
  access: 'public',
  body: registry.register('SignupRequest', signupSchema),
  responses: {
    201: { description: 'Account created; verification code sent', schema: verificationRequiredSchema },
    409: { description: 'Username (USERNAME_TAKEN) or email (EMAIL_TAKEN) already used' },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/auth/verify-email',
  tag,
  summary: 'Verify the email with the emailed code and finish signing in',
  description: 'Five wrong codes invalidate the code. On success the email is marked verified, the refresh cookie is set and an access token returned.',
  access: 'public',
  body: registry.register('VerifyEmailRequest', verifyEmailSchema),
  responses: {
    200: { description: 'Verified and signed in', schema: loginSuccessSchema },
    400: { description: 'Wrong (CODE_INVALID) or expired (CODE_EXPIRED) code' },
    401: { description: 'Challenge expired or invalid (CHALLENGE_INVALID)' },
    429: { description: 'Too many wrong codes (CODE_ATTEMPTS_EXCEEDED)' },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/auth/verify-email/resend',
  tag,
  summary: 'Email a new verification code',
  description: 'At most one code per minute. The previous code stops working.',
  access: 'public',
  body: registry.register('ResendCodeRequest', resendCodeSchema),
  responses: {
    200: { description: 'New code sent', schema: verificationRequiredSchema },
    401: { description: 'Challenge expired or invalid (CHALLENGE_INVALID)' },
    409: { description: 'Nothing to verify (ALREADY_VERIFIED)' },
    429: { description: 'Asked again too soon (CODE_RESEND_TOO_SOON); details.retryAfter in seconds' },
    502: { description: 'The email could not be sent (EMAIL_SEND_FAILED)' },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/auth/password/forgot',
  tag,
  summary: 'Email a password reset code',
  description: 'Always answers 200 with the same message, whether or not an account uses the email. At most one code per minute.',
  access: 'public',
  body: registry.register('ForgotPasswordRequest', forgotPasswordSchema),
  responses: { 200: { description: 'Request accepted', schema: messageSchema } },
});

documentRoute({
  method: 'post',
  path: '/api/v1/auth/password/reset',
  tag,
  summary: 'Set a new password with the emailed code',
  description: 'Unlocks the account, marks the email verified and signs the user out of every device.',
  access: 'public',
  body: registry.register('ResetPasswordWithCodeRequest', resetPasswordWithCodeSchema),
  responses: {
    200: { description: 'Password changed', schema: messageSchema },
    400: { description: 'Wrong (CODE_INVALID) or expired (CODE_EXPIRED) code' },
    429: { description: 'Too many wrong codes (CODE_ATTEMPTS_EXCEEDED)' },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/auth/organisation',
  tag,
  summary: 'Create the first organisation of a self-registered user',
  description:
    'Creates the company and its head-office branch ("00"), assigns the user to it and gives them the Admin role. Only for a signed-in user with no role and no branch. Returns a new access token carrying the role and branch.',
  access: 'authenticated',
  body: registry.register('CreateOrganisationRequest', createOrganisationSchema),
  responses: {
    201: {
      description: 'Organisation created',
      schema: z.object({ company: z.object({ id: z.string().uuid(), tin: z.string() }).passthrough(), branch: z.object({ id: z.string().uuid() }).passthrough(), accessToken: z.string() }),
    },
    409: { description: 'The user already has an organisation (ORGANISATION_EXISTS) or the TIN is taken (COMPANY_TIN_TAKEN)' },
  },
});
