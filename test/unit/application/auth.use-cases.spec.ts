import { describe, expect, it, vi } from 'vitest';
import type {
  AuditLogRepositoryPort,
  EmailOutboxRepositoryPort,
} from '../../../src/application/ports/audit-and-email.ports.js';
import type {
  AuthPort,
  AuthSession,
} from '../../../src/application/ports/auth.port.js';
import { AuthUseCases } from '../../../src/application/use-cases/auth/auth.use-cases.js';
import { DomainError } from '../../../src/domain/common/domain-error.js';

const MOCK_SESSION: AuthSession = {
  accessToken: 'jwt-access',
  refreshToken: 'jwt-refresh',
  expiresIn: 3600,
  tokenType: 'bearer',
  user: {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'client@entreprise.ci',
    phone: null,
    fullName: 'Awa Koné',
    aal: 'aal1',
    factorId: null,
  },
};

function createUseCases(smsEnabled: boolean) {
  const mocks = {
    registerWithEmail: vi.fn().mockResolvedValue(MOCK_SESSION),
    createConfirmedUserWithPin: vi.fn().mockResolvedValue(MOCK_SESSION),
    loginWithPin: vi.fn().mockResolvedValue(MOCK_SESSION),
    changePin: vi.fn().mockResolvedValue(undefined),
    resetPinWithEmailOtp: vi.fn().mockResolvedValue(MOCK_SESSION),
    requestEmailOtp: vi.fn().mockResolvedValue(undefined),
    verifyEmailOtp: vi.fn().mockResolvedValue(MOCK_SESSION),
    requestSmsOtp: vi.fn().mockResolvedValue(undefined),
    verifySmsOtp: vi.fn().mockResolvedValue(MOCK_SESSION),
    refreshSession: vi.fn().mockResolvedValue(MOCK_SESSION),
    logout: vi.fn().mockResolvedValue(undefined),
    verifyAccessToken: vi.fn().mockResolvedValue(MOCK_SESSION.user),
    enrollTotpMfa: vi.fn(),
    verifyTotpMfa: vi.fn(),
    auditRecord: vi.fn().mockResolvedValue(undefined),
    emailEnqueue: vi.fn().mockResolvedValue(undefined),
  };

  const authPort: AuthPort = {
    isSmsOtpEnabled: () => smsEnabled,
    registerWithEmail: mocks.registerWithEmail,
    createConfirmedUserWithPin: mocks.createConfirmedUserWithPin,
    loginWithPin: mocks.loginWithPin,
    changePin: mocks.changePin,
    resetPinWithEmailOtp: mocks.resetPinWithEmailOtp,
    requestEmailOtp: mocks.requestEmailOtp,
    verifyEmailOtp: mocks.verifyEmailOtp,
    requestSmsOtp: mocks.requestSmsOtp,
    verifySmsOtp: mocks.verifySmsOtp,
    refreshSession: mocks.refreshSession,
    logout: mocks.logout,
    verifyAccessToken: mocks.verifyAccessToken,
    enrollTotpMfa: mocks.enrollTotpMfa,
    verifyTotpMfa: mocks.verifyTotpMfa,
  };

  const auditRepo: AuditLogRepositoryPort = {
    record: mocks.auditRecord,
  };

  const emailOutboxRepo: EmailOutboxRepositoryPort = {
    enqueue: mocks.emailEnqueue,
  };

  return {
    useCases: new AuthUseCases(authPort, auditRepo, emailOutboxRepo),
    mocks,
  };
}

describe('AuthUseCases (Email + PIN 5 chiffres + Email OTP + SMS OTP non bloquant)', () => {
  it('permet inscription email + code PIN à 5 chiffres sans téléphone et met en file l’email bienvenue', async () => {
    const { useCases, mocks } = createUseCases(false);

    const session = await useCases.registerWithEmail({
      email: 'CLIENT@Entreprise.ci',
      pin: '04829',
      fullName: 'Awa Koné',
    });

    expect(session.user.email).toBe('client@entreprise.ci');
    expect(mocks.registerWithEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'client@entreprise.ci',
        pin: '04829',
      }),
    );
    expect(mocks.emailEnqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        toEmail: 'client@entreprise.ci',
        templateKey: 'bienvenue',
      }),
    );
    expect(mocks.auditRecord).toHaveBeenCalledWith(
      null,
      expect.objectContaining({ action: 'auth.register' }),
    );
  });

  it('refuse un code PIN faible (ex: 12345, 00000) à l’inscription', async () => {
    const { useCases, mocks } = createUseCases(false);

    await expect(
      useCases.registerWithEmail({
        email: 'client@entreprise.ci',
        pin: '12345',
        fullName: 'Awa Koné',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(mocks.registerWithEmail).not.toHaveBeenCalled();
  });

  it('refuse un code PIN invalide (autre que 5 chiffres) à la connexion', async () => {
    const { useCases, mocks } = createUseCases(false);

    await expect(
      useCases.loginWithPin({ email: 'client@entreprise.ci', pin: '1234' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(mocks.loginWithPin).not.toHaveBeenCalled();
  });

  it('permet la connexion par OTP Email même quand le fournisseur SMS est désactivé', async () => {
    const { useCases, mocks } = createUseCases(false);

    const res = await useCases.requestEmailOtp('client@entreprise.ci');
    expect(res).toEqual({ sent: true, channel: 'email' });
    expect(mocks.requestEmailOtp).toHaveBeenCalledWith('client@entreprise.ci');

    const session = await useCases.verifyEmailOtp({
      email: 'client@entreprise.ci',
      token: '123456',
    });
    expect(session.accessToken).toBe('jwt-access');
  });

  it('renvoie SMS_PROVIDER_NOT_CONFIGURED pour OTP SMS quand AUTH_SMS_OTP_ENABLED=false', async () => {
    const { useCases, mocks } = createUseCases(false);

    await expect(useCases.requestSmsOtp('+2250701020304')).rejects.toMatchObject(
      {
        name: 'DomainError',
        code: 'SMS_PROVIDER_NOT_CONFIGURED',
      } satisfies Partial<DomainError>,
    );
    expect(mocks.requestSmsOtp).not.toHaveBeenCalled();
  });

  it('active OTP SMS automatiquement dès que AUTH_SMS_OTP_ENABLED=true', async () => {
    const { useCases, mocks } = createUseCases(true);

    const res = await useCases.requestSmsOtp('+225 07 01 02 03 04');
    expect(res).toEqual({ sent: true, channel: 'sms' });
    expect(mocks.requestSmsOtp).toHaveBeenCalledWith('+2250701020304');
  });

  it('autorise verifyMfa sans factorId (résolution automatique du facteur TOTP actif)', async () => {
    const { useCases, mocks } = createUseCases(false);
    mocks.verifyTotpMfa.mockResolvedValue({
      ...MOCK_SESSION,
      user: { ...MOCK_SESSION.user, aal: 'aal2', factorId: 'factor-uuid-1' },
    });

    const session = await useCases.verifyMfa('jwt-aal1', '654321');
    expect(mocks.verifyTotpMfa).toHaveBeenCalledWith(
      'jwt-aal1',
      '654321',
      undefined,
    );
    expect(session.user.aal).toBe('aal2');
    expect(session.user.factorId).toBe('factor-uuid-1');
  });

  it('permet de changer son code PIN avec un nouveau PIN fort et refuse un PIN faible ou identique', async () => {
    const { useCases, mocks } = createUseCases(false);

    await expect(
      useCases.changePin(MOCK_SESSION.user.id, 'client@entreprise.ci', '12345', '00000'),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    await expect(
      useCases.changePin(MOCK_SESSION.user.id, 'client@entreprise.ci', '48291', '48291'),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    const res = await useCases.changePin(
      MOCK_SESSION.user.id,
      'client@entreprise.ci',
      '12345',
      '48291',
    );
    expect(res).toEqual({ changed: true });
    expect(mocks.changePin).toHaveBeenCalledWith(
      expect.objectContaining({ currentPin: '12345', newPin: '48291' }),
    );
  });

  it('permet de réinitialiser un PIN oublié via Email OTP avec validation PIN fort', async () => {
    const { useCases, mocks } = createUseCases(false);

    await expect(
      useCases.resetPinWithEmailOtp({
        email: 'client@entreprise.ci',
        otpToken: '123456',
        newPin: '12345',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    const session = await useCases.resetPinWithEmailOtp({
      email: 'client@entreprise.ci',
      otpToken: '123456',
      newPin: '73915',
    });
    expect(session.accessToken).toBe('jwt-access');
    expect(mocks.resetPinWithEmailOtp).toHaveBeenCalledWith({
      email: 'client@entreprise.ci',
      otpToken: '123456',
      newPin: '73915',
    });
  });
});
