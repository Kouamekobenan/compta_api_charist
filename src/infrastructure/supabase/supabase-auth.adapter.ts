import { createHmac } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Session, User } from '@supabase/supabase-js';
import type {
  AuthenticatedUser,
  AuthPort,
  AuthSession,
  LoginWithPinInput,
  MfaEnrollmentResult,
  RegisterInput,
  VerifyEmailOtpInput,
  VerifySmsOtpInput,
} from '../../application/ports/auth.port.js';
import { DomainError } from '../../domain/common/domain-error.js';
import type { AppEnvConfig } from '../config/env.config.js';
import { SupabaseUserClientFactory } from './supabase-clients.js';

@Injectable()
export class SupabaseAuthAdapter implements AuthPort {
  private readonly smsOtpEnabled: boolean;
  private readonly pinPepper: string;

  constructor(
    private readonly clientFactory: SupabaseUserClientFactory,
    private readonly configService: ConfigService<AppEnvConfig>,
  ) {
    this.smsOtpEnabled =
      this.configService.get('AUTH_SMS_OTP_ENABLED', { infer: true }) ?? false;
    this.pinPepper =
      this.configService.get('AUTH_PIN_PEPPER', { infer: true }) ??
      'dev-pin-pepper-change-in-production';
  }

  /**
   * Dérive un secret à haute entropie (36 caractères) à partir de l'email et du code PIN à 5 chiffres
   * avec un poivre serveur HMAC-SHA256. Compatible avec les exigences de longueur de Supabase Auth
   * et empêche tout brute-force direct côté Supabase.
   */
  private derivePinSecret(email: string, pin: string): string {
    const digest = createHmac('sha256', this.pinPepper)
      .update(`${email.trim().toLowerCase()}:${pin.trim()}`)
      .digest('hex')
      .slice(0, 32);
    return `PIN_${digest}`;
  }

  isSmsOtpEnabled(): boolean {
    return this.smsOtpEnabled;
  }

  async registerWithEmail(input: RegisterInput): Promise<AuthSession> {
    const client = this.clientFactory.createAnonClient();
    const derivedPassword = this.derivePinSecret(input.email, input.pin);
    const { data, error } = await client.auth.signUp({
      email: input.email,
      password: derivedPassword,
      options: {
        data: {
          full_name: input.fullName,
          phone: input.phone ?? null,
        },
      },
    });

    if (error || !data.user) {
      throw new DomainError(
        'VALIDATION_ERROR',
        error?.message ?? 'Échec de la création du compte.',
      );
    }

    if (!data.session) {
      return {
        accessToken: '',
        refreshToken: '',
        expiresIn: 0,
        tokenType: 'bearer',
        requiresEmailConfirmation: true,
        user: this.mapUser(data.user, null),
      };
    }

    return this.mapSession(data.session, data.user);
  }

  async loginWithPin(input: LoginWithPinInput): Promise<AuthSession> {
    const client = this.clientFactory.createAnonClient();
    const derivedPassword = this.derivePinSecret(input.email, input.pin);
    const { data, error } = await client.auth.signInWithPassword({
      email: input.email,
      password: derivedPassword,
    });

    if (error || !data.session || !data.user) {
      throw new DomainError(
        'UNAUTHORIZED',
        'Email ou code PIN invalide.',
      );
    }

    return this.mapSession(data.session, data.user);
  }

  async requestEmailOtp(email: string): Promise<void> {
    const client = this.clientFactory.createAnonClient();
    const { error } = await client.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: true },
    });
    if (error) {
      throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    }
  }

  async verifyEmailOtp(input: VerifyEmailOtpInput): Promise<AuthSession> {
    const client = this.clientFactory.createAnonClient();
    const { data, error } = await client.auth.verifyOtp({
      email: input.email,
      token: input.token,
      type: 'email',
    });

    if (error || !data.session || !data.user) {
      throw new DomainError(
        'UNAUTHORIZED',
        error?.message ?? 'Code OTP email invalide ou expiré.',
      );
    }

    return this.mapSession(data.session, data.user);
  }

  async requestSmsOtp(phone: string): Promise<void> {
    if (!this.smsOtpEnabled) {
      throw new DomainError(
        'SMS_PROVIDER_NOT_CONFIGURED',
        'Fournisseur SMS non configuré.',
      );
    }
    const client = this.clientFactory.createAnonClient();
    const { error } = await client.auth.signInWithOtp({
      phone,
      options: { shouldCreateUser: true },
    });
    if (error) {
      throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    }
  }

  async verifySmsOtp(input: VerifySmsOtpInput): Promise<AuthSession> {
    if (!this.smsOtpEnabled) {
      throw new DomainError(
        'SMS_PROVIDER_NOT_CONFIGURED',
        'Fournisseur SMS non configuré.',
      );
    }
    const client = this.clientFactory.createAnonClient();
    const { data, error } = await client.auth.verifyOtp({
      phone: input.phone,
      token: input.token,
      type: 'sms',
    });

    if (error || !data.session || !data.user) {
      throw new DomainError(
        'UNAUTHORIZED',
        error?.message ?? 'Code SMS invalide ou expiré.',
      );
    }

    return this.mapSession(data.session, data.user);
  }

  async refreshSession(refreshToken: string): Promise<AuthSession> {
    const client = this.clientFactory.createAnonClient();
    const { data, error } = await client.auth.refreshSession({
      refresh_token: refreshToken,
    });
    if (error || !data.session || !data.user) {
      throw new DomainError(
        'UNAUTHORIZED',
        error?.message ?? 'Jeton de rafraîchissement invalide.',
      );
    }
    return this.mapSession(data.session, data.user);
  }

  async logout(accessToken: string): Promise<void> {
    const client = this.clientFactory.createForUser(accessToken);
    const { error } = await client.auth.signOut();
    if (error) {
      throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    }
  }

  async verifyAccessToken(accessToken: string): Promise<AuthenticatedUser> {
    const client = this.clientFactory.createForUser(accessToken);
    const { data, error } = await client.auth.getUser(accessToken);
    if (error || !data.user) {
      throw new DomainError('UNAUTHORIZED', 'Jeton JWT invalide ou expiré.');
    }

    const aal = this.extractAalFromJwt(accessToken);
    return this.mapUser(data.user, aal);
  }

  async enrollTotpMfa(
    accessToken: string,
    friendlyName = 'SMT Admin Authenticator',
  ): Promise<MfaEnrollmentResult> {
    const client = this.clientFactory.createForUser(accessToken);
    const { data, error } = await client.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName,
    });
    if (error || !data) {
      throw new DomainError(
        'EXTERNAL_SERVICE_ERROR',
        error?.message ?? 'Impossible d’enrôler la double authentification.',
      );
    }
    return {
      factorId: data.id,
      qrCode: data.totp.qr_code,
      secret: data.totp.secret,
      uri: data.totp.uri,
    };
  }

  async verifyTotpMfa(
    accessToken: string,
    factorId: string,
    code: string,
  ): Promise<AuthSession> {
    const client = this.clientFactory.createForUser(accessToken);
    const { data: challenge, error: challengeErr } =
      await client.auth.mfa.challenge({ factorId });
    if (challengeErr || !challenge) {
      throw new DomainError(
        'UNAUTHORIZED',
        challengeErr?.message ?? 'Challenge MFA échoué.',
      );
    }

    const { data, error } = await client.auth.mfa.verify({
      factorId,
      challengeId: challenge.id,
      code,
    });
    if (error || !data) {
      throw new DomainError(
        'UNAUTHORIZED',
        error?.message ?? 'Code 2FA invalide.',
      );
    }

    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: data.expires_in,
      tokenType: data.token_type,
      user: this.mapUser(data.user, 'aal2'),
    };
  }

  private mapSession(session: Session, user: User): AuthSession {
    return {
      accessToken: session.access_token,
      refreshToken: session.refresh_token,
      expiresIn: session.expires_in,
      tokenType: session.token_type,
      user: this.mapUser(user, this.extractAalFromJwt(session.access_token)),
    };
  }

  private mapUser(user: User, aal: 'aal1' | 'aal2' | null): AuthenticatedUser {
    const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
    const rawPhone =
      user.phone && user.phone.trim().length > 0
        ? user.phone
        : typeof meta['phone'] === 'string' && meta['phone'].trim().length > 0
          ? meta['phone']
          : null;
    return {
      id: user.id,
      email: user.email ?? null,
      phone: rawPhone,
      fullName: typeof meta['full_name'] === 'string' ? meta['full_name'] : '',
      aal,
    };
  }

  private extractAalFromJwt(token: string): 'aal1' | 'aal2' | null {
    try {
      const parts = token.split('.');
      if (parts.length < 2) return null;
      const payload = JSON.parse(
        Buffer.from(parts[1], 'base64url').toString('utf8'),
      ) as Record<string, unknown>;
      if (payload['aal'] === 'aal1' || payload['aal'] === 'aal2') {
        return payload['aal'];
      }
      return null;
    } catch {
      return null;
    }
  }
}
