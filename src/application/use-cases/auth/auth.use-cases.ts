import { createHash } from 'node:crypto';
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
import type { OrganizationRepositoryPort } from '../../ports/organization.repository.js';

export class AuthUseCases {
  constructor(
    private readonly authPort: AuthPort,
    private readonly auditLogRepo: AuditLogRepositoryPort,
    private readonly emailOutboxRepo: EmailOutboxRepositoryPort,
    private readonly orgRepo?: OrganizationRepositoryPort,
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
    code: string,
    factorId?: string,
  ): Promise<AuthSession> {
    return this.authPort.verifyTotpMfa(accessToken, code.trim(), factorId?.trim() || undefined);
  }

  async changePin(
    userId: string,
    email: string | null,
    currentPin: string,
    newPin: string,
  ): Promise<{ changed: true }> {
    if (!email) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Une adresse email est requise pour modifier le code PIN.',
      );
    }
    const validCurrent = PinCode.create(currentPin).value;
    const validNew = PinCode.createStrong(newPin).value;

    if (validCurrent === validNew) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Le nouveau code PIN doit être différent de l’ancien.',
      );
    }

    await this.authPort.changePin({
      userId,
      email: email.trim().toLowerCase(),
      currentPin: validCurrent,
      newPin: validNew,
    });

    await this.auditLogRepo.record(null, {
      actorId: userId,
      actorRole: 'user',
      action: 'auth.pin_changed',
      resourceType: 'profile',
      resourceId: userId,
    });

    return { changed: true };
  }

  async resetPinWithEmailOtp(input: {
    email: string;
    otpToken: string;
    newPin: string;
  }): Promise<AuthSession> {
    const email = input.email.trim().toLowerCase();
    if (!email || !email.includes('@')) {
      throw new DomainError('VALIDATION_ERROR', 'Adresse email invalide.');
    }
    const validNewPin = PinCode.createStrong(input.newPin).value;
    const otpToken = input.otpToken.trim();
    if (otpToken.length < 6) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Le code OTP email doit contenir au moins 6 caractères.',
      );
    }

    const session = await this.authPort.resetPinWithEmailOtp({
      email,
      otpToken,
      newPin: validNewPin,
    });

    await this.auditLogRepo.record(null, {
      actorId: session.user.id,
      actorRole: 'user',
      action: 'auth.pin_reset',
      resourceType: 'profile',
      resourceId: session.user.id,
      metadata: { channel: 'email_otp' },
    });

    return session;
  }

  async acceptInvitation(input: {
    token: string;
    fullName: string;
    pin: string;
    phone?: string;
  }): Promise<AuthSession & { organizationId: string; role: string }> {
    if (!this.orgRepo) {
      throw new DomainError(
        'EXTERNAL_SERVICE_ERROR',
        'Repository organisations indisponible.',
      );
    }

    const token = input.token.trim();
    if (token.length < 16) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Jeton d’invitation invalide.',
      );
    }

    const fullName = input.fullName.trim();
    if (fullName.length < 2) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Le nom complet doit contenir au moins 2 caractères.',
      );
    }

    const strongPin = PinCode.createStrong(input.pin).value;
    const normalizedPhone = input.phone
      ? PhoneNumber.create(input.phone).value
      : undefined;

    const tokenHash = createHash('sha256').update(token).digest('hex');
    const invitation =
      await this.orgRepo.findPendingInvitationByTokenHash(tokenHash);

    if (!invitation) {
      throw new DomainError(
        'NOT_FOUND',
        'Invitation introuvable ou déjà utilisée.',
      );
    }

    if (new Date(invitation.expiresAt).getTime() <= Date.now()) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        'Cette invitation a expiré (valable 7 jours). Demandez une nouvelle invitation au propriétaire.',
      );
    }

    // Crée l'utilisateur confirmé avec son code PIN fort à 5 chiffres et ouvre sa session JWT
    const session = await this.authPort.createConfirmedUserWithPin({
      email: invitation.email,
      pin: strongPin,
      fullName,
      phone: normalizedPhone,
    });

    // Associe le membre à l'entreprise avec le rôle invité et marque l'invitation acceptée
    await this.orgRepo.acceptInvitationAndAttachMember({
      invitationId: invitation.id,
      organizationId: invitation.organizationId,
      userId: session.user.id,
      role: invitation.role,
    });

    await this.auditLogRepo.record(null, {
      actorId: session.user.id,
      actorRole: invitation.role,
      organizationId: invitation.organizationId,
      action: 'membership.invitation_accepted',
      resourceType: 'organization_invitation',
      resourceId: invitation.id,
      metadata: { email: invitation.email, role: invitation.role },
    });

    return {
      ...session,
      organizationId: invitation.organizationId,
      role: invitation.role,
    };
  }
}
