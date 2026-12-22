import { DomainError } from '../../../domain/common/domain-error.js';
import { PhoneNumber } from '../../../domain/value-objects/phone-number.js';
import { PinCode } from '../../../domain/value-objects/pin-code.js';
import type {
  AuditLogRepositoryPort,
  EmailOutboxRepositoryPort,
} from '../../ports/audit-and-email.ports.js';
import type {
  AuthPort,
  AuthSession,
  LoginWithPinInput,
  MfaEnrollmentResult,
  RegisterInput,
  VerifyEmailOtpInput,
  VerifySmsOtpInput,
} from '../../ports/auth.port.js';

export class AuthUseCases {
  constructor(
    private readonly authPort: AuthPort,
    private readonly auditLogRepo: AuditLogRepositoryPort,
    private readonly emailOutboxRepo: EmailOutboxRepositoryPort,
  ) {}

  async registerWithEmail(input: RegisterInput): Promise<AuthSession> {
    const email = input.email.trim().toLowerCase();
    const fullName = input.fullName.trim();
    if (!email || !email.includes('@')) {
      throw new DomainError('VALIDATION_ERROR', 'Adresse email invalide.');
    }
    const pin = PinCode.createStrong(input.pin).value;

    const normalizedPhone = input.phone
      ? PhoneNumber.create(input.phone).value
      : undefined;

    const session = await this.authPort.registerWithEmail({
      email,
      pin,
      fullName,
      phone: normalizedPhone,
    });

    await this.emailOutboxRepo.enqueue({
      toEmail: email,
      templateKey: 'bienvenue',
      payload: { fullName },
    });

    await this.auditLogRepo.record(null, {
      actorId: session.user.id,
      actorRole: 'user',
      action: 'auth.register',
      resourceType: 'profile',
      resourceId: session.user.id,
      metadata: { channel: 'email_pin' },
    });

    return session;
  }

  async loginWithPin(input: LoginWithPinInput): Promise<AuthSession> {
    const email = input.email.trim().toLowerCase();
    const pin = PinCode.create(input.pin).value;
    const session = await this.authPort.loginWithPin({
      email,
      pin,
    });

    await this.auditLogRepo.record(null, {
      actorId: session.user.id,
      actorRole: 'user',
      action: 'auth.login',
      resourceType: 'session',
      metadata: { channel: 'email_pin' },
    });

    return session;
  }

  async requestEmailOtp(email: string): Promise<{ sent: true; channel: 'email' }> {
    const normalized = email.trim().toLowerCase();
    if (!normalized || !normalized.includes('@')) {
      throw new DomainError('VALIDATION_ERROR', 'Adresse email invalide.');
    }
    await this.authPort.requestEmailOtp(normalized);
    return { sent: true, channel: 'email' };
  }

  async verifyEmailOtp(input: VerifyEmailOtpInput): Promise<AuthSession> {
    const email = input.email.trim().toLowerCase();
    const session = await this.authPort.verifyEmailOtp({
      email,
      token: input.token.trim(),
    });

    await this.auditLogRepo.record(null, {
      actorId: session.user.id,
      actorRole: 'user',
      action: 'auth.login',
      resourceType: 'session',
      metadata: { channel: 'email_otp' },
    });

    return session;
  }

  /**
   * Préparé mais non bloquant tant qu'un fournisseur SMS n'est pas configuré
   * (AUTH_SMS_OTP_ENABLED=false).
   */
  async requestSmsOtp(phone: string): Promise<{ sent: true; channel: 'sms' }> {
    if (!this.authPort.isSmsOtpEnabled()) {
      throw new DomainError(
        'SMS_PROVIDER_NOT_CONFIGURED',
        'La connexion par code SMS n’est pas encore activée (fournisseur SMS non configuré). Utilisez la connexion par email ou OTP email.',
      );
    }
    const normalized = PhoneNumber.create(phone).value;
    await this.authPort.requestSmsOtp(normalized);
    return { sent: true, channel: 'sms' };
  }

  async verifySmsOtp(input: VerifySmsOtpInput): Promise<AuthSession> {
    if (!this.authPort.isSmsOtpEnabled()) {
      throw new DomainError(
        'SMS_PROVIDER_NOT_CONFIGURED',
        'La connexion par code SMS n’est pas encore activée (fournisseur SMS non configuré). Utilisez la connexion par email ou OTP email.',
      );
    }
    const normalized = PhoneNumber.create(input.phone).value;
    const session = await this.authPort.verifySmsOtp({
      phone: normalized,
      token: input.token.trim(),
    });

    await this.auditLogRepo.record(null, {
      actorId: session.user.id,
      actorRole: 'user',
      action: 'auth.login',
      resourceType: 'session',
      metadata: { channel: 'sms_otp' },
    });

    return session;
  }

  async refreshSession(refreshToken: string): Promise<AuthSession> {
    return this.authPort.refreshSession(refreshToken);
  }

  async logout(accessToken: string): Promise<void> {
    await this.authPort.logout(accessToken);
  }

  async enrollMfa(
    accessToken: string,
    friendlyName?: string,
  ): Promise<MfaEnrollmentResult> {
    return this.authPort.enrollTotpMfa(accessToken, friendlyName);
  }

  async verifyMfa(
    accessToken: string,
    factorId: string,
    code: string,
  ): Promise<AuthSession> {
    return this.authPort.verifyTotpMfa(accessToken, factorId, code);
  }
}
