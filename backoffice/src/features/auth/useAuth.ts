import { createContext, useContext } from 'react';
import type { CurrentUserDto, LoginInput, LoginResponse, VerifyEmailInput } from '@cmsr/shared';

export type AuthState = {
  status: 'loading' | 'anonymous' | 'authenticated';
  user: CurrentUserDto | null;
  activeBranchId: string | null;
  /** Signs in, or returns VERIFICATION_REQUIRED when the email must be verified first. */
  login: (input: LoginInput) => Promise<LoginResponse>;
  /** Submits the emailed code; on success the user is signed in. */
  verifyEmail: (input: VerifyEmailInput) => Promise<void>;
  /** Uses a new access token (e.g. after creating the organisation) and reloads the user. */
  applyAccessToken: (token: string) => Promise<void>;
  logout: () => Promise<void>;
  setActiveBranchId: (branchId: string) => void;
};

export const AuthContext = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>');
  return value;
}
