export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  tokenType: string;
  requiresEmailConfirmation?: boolean;
  user: AuthenticatedUser;
}

export type PlatformAdminRole = 'super_admin' | 'admin' | 'support';

export interface AuthenticatedUser {
  id: string;
  email: string | null;
  phone: string | null;
  fullName: string;
  aal: 'aal1' | 'aal2' | null;
  factorId: string | null;
  isPlatformAdmin?: boolean;
  adminRole?: PlatformAdminRole | null;
}

export interface RegisterInput {
  email: string;
  pin: string;
  fullName: string;
  phone?: string;
}

export interface LoginWithPinInput {
  email: string;
  pin: string;
}

export interface VerifyEmailOtpInput {
  email: string;
  token: string;
}

export interface VerifySmsOtpInput {
  phone: string;
  token: string;
}

export interface MfaEnrollmentResult {
  factorId: string;
  qrCode: string;
  secret: string;
  uri: string;
}

export interface ChangePinInput {
  userId: string;
  email: string;
  currentPin: string;
  newPin: string;
}

export interface ResetPinWithEmailOtpInput {
  email: string;
  otpToken: string;
  newPin: string;
}

export interface CreateConfirmedUserWithPinInput {
  email: string;
  pin: string;
  fullName: string;
  phone?: string;
}

export interface AuthPort {
  isSmsOtpEnabled(): boolean;
  registerWithEmail(input: RegisterInput): Promise<AuthSession>;
  createConfirmedUserWithPin(
    input: CreateConfirmedUserWithPinInput,
  ): Promise<AuthSession>;
  loginWithPin(input: LoginWithPinInput): Promise<AuthSession>;
  changePin(input: ChangePinInput): Promise<void>;
  resetPinWithEmailOtp(input: ResetPinWithEmailOtpInput): Promise<AuthSession>;
  requestEmailOtp(email: string): Promise<void>;
  verifyEmailOtp(input: VerifyEmailOtpInput): Promise<AuthSession>;
  requestSmsOtp(phone: string): Promise<void>;
  verifySmsOtp(input: VerifySmsOtpInput): Promise<AuthSession>;
  refreshSession(refreshToken: string): Promise<AuthSession>;
  logout(accessToken: string): Promise<void>;
  verifyAccessToken(accessToken: string): Promise<AuthenticatedUser>;
  enrollTotpMfa(
    accessToken: string,
    friendlyName?: string,
  ): Promise<MfaEnrollmentResult>;
  verifyTotpMfa(
    accessToken: string,
    code: string,
    factorId?: string,
  ): Promise<AuthSession>;
}

export const AUTH_PORT = Symbol('AUTH_PORT');
