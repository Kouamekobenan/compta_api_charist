import type { ExecutionContext } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AdminRepositoryPort } from '../../../src/application/ports/admin.repository.js';
import type {
  AuditLogRepositoryPort,
  EmailOutboxRepositoryPort,
} from '../../../src/application/ports/audit-and-email.ports.js';
import type { UserRequestContext } from '../../../src/application/ports/organization.repository.js';
import { AdminUseCases } from '../../../src/application/use-cases/admin/admin.use-cases.js';
import type { SupabaseUserClientFactory } from '../../../src/infrastructure/supabase/supabase-clients.js';
import { PlatformAdminMfaGuard } from '../../../src/presentation/guards/platform-admin-mfa.guard.js';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_CTX: UserRequestContext = {
  userId: '99999999-9999-4999-8999-999999999999',
  accessToken: 'admin-jwt-aal2',
  email: 'admin@smt.ci',
};

describe('AdminUseCases — Suspension, réactivation & journal d’audit', () => {
  it('exige un motif obligatoire, suspend immédiatement, envoie un email et trace dans audit_logs', async () => {
    const setStatusMock = vi.fn().mockResolvedValue({
      id: ORG_ID,
      status: 'suspended',
      name: 'Boutique Treichville',
    });
    const emailEnqueueMock = vi.fn().mockResolvedValue(undefined);
    const auditRecordMock = vi.fn().mockResolvedValue(undefined);

    const adminRepo = {
      setOrganizationStatus: setStatusMock,
      findOwnerEmailForOrg: vi.fn().mockResolvedValue('owner@boutique.ci'),
    } as unknown as AdminRepositoryPort;

    const useCases = new AdminUseCases(
      adminRepo,
      { enqueue: emailEnqueueMock } satisfies EmailOutboxRepositoryPort,
      { record: auditRecordMock } satisfies AuditLogRepositoryPort,
    );

    // Motif trop court refusé
    await expect(
      useCases.suspendOrganization(ADMIN_CTX, ORG_ID, 'non'),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(setStatusMock).not.toHaveBeenCalled();

    // Suspension valide
    const res = await useCases.suspendOrganization(
      ADMIN_CTX,
      ORG_ID,
      'Impayé prolongé après relances',
    );
    expect(res.status).toBe('suspended');
    expect(emailEnqueueMock).toHaveBeenCalledWith(
      expect.objectContaining({
        toEmail: 'owner@boutique.ci',
        templateKey: 'suspension',
      }),
    );
    expect(auditRecordMock).toHaveBeenCalledWith(
      ADMIN_CTX,
      expect.objectContaining({
        action: 'admin.organization.suspended',
        organizationId: ORG_ID,
      }),
    );
  });
});

describe('PlatformAdminMfaGuard — Double authentification obligatoire', () => {
  function makeGuard(isAdminRowPresent: boolean) {
    const mockClient = {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: isAdminRowPresent
                  ? { user_id: ADMIN_CTX.userId, is_active: true }
                  : null,
                error: null,
              }),
            }),
          }),
        }),
      }),
    };
    const factory = {
      createForUser: () => mockClient,
    } as unknown as SupabaseUserClientFactory;

    return new PlatformAdminMfaGuard(factory);
  }

  function makeContext(aal: 'aal1' | 'aal2' | null): ExecutionContext {
    return {
      switchToHttp: () => ({
        getRequest: () => ({
          accessToken: 'jwt',
          user: {
            id: ADMIN_CTX.userId,
            email: ADMIN_CTX.email,
            phone: null,
            fullName: 'Admin',
            aal,
          },
        }),
      }),
    } as unknown as ExecutionContext;
  }

  it('refuse un utilisateur non-admin', async () => {
    const guard = makeGuard(false);
    await expect(guard.canActivate(makeContext('aal2'))).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('refuse un administrateur sans 2FA validée (aal1)', async () => {
    const guard = makeGuard(true);
    await expect(guard.canActivate(makeContext('aal1'))).rejects.toMatchObject({
      code: 'MFA_REQUIRED',
    });
  });

  it('autorise un administrateur actif avec session 2FA (aal2)', async () => {
    const guard = makeGuard(true);
    await expect(guard.canActivate(makeContext('aal2'))).resolves.toBe(true);
  });
});
