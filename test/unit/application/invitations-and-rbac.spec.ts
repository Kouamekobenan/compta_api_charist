import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import type {
  AuditLogRepositoryPort,
  EmailOutboxRepositoryPort,
} from '../../../src/application/ports/audit-and-email.ports.js';
import type {
  AuthPort,
  AuthSession,
} from '../../../src/application/ports/auth.port.js';
import type {
  CreateInvitationData,
  OrganizationInvitation,
  OrganizationRepositoryPort,
  UserRequestContext,
} from '../../../src/application/ports/organization.repository.js';
import { AuthUseCases } from '../../../src/application/use-cases/auth/auth.use-cases.js';
import { OrganizationUseCases } from '../../../src/application/use-cases/organizations/organization.use-cases.js';
import type { Membership } from '../../../src/domain/entities/core.entities.js';
import { OrganizationRoleGuard } from '../../../src/presentation/guards/organization-role.guard.js';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const OWNER_CTX: UserRequestContext = {
  userId: '22222222-2222-4222-8222-222222222222',
  accessToken: 'jwt-owner',
  email: 'owner@entreprise.ci',
};

describe('Invitations par e-mail (Cas A existant / Cas B invitation 7j / Acceptation)', () => {
  it('Cas A : associe immédiatement si un compte existe déjà avec cet email', async () => {
    const existingUserId = '33333333-3333-4333-8333-333333333333';
    const memberId = '44444444-4444-4444-8444-444444444444';

    const addMemberMock = vi.fn().mockResolvedValue({
      id: memberId,
      organizationId: ORG_ID,
      userId: existingUserId,
      role: 'accountant',
      createdAt: '2026-12-23T10:00:00Z',
      updatedAt: '2026-12-23T10:00:00Z',
      version: 1,
      deletedAt: null,
    } satisfies Membership);

    const orgRepo = {
      findUserIdByEmail: vi.fn().mockResolvedValue(existingUserId),
      addMember: addMemberMock,
    } as unknown as OrganizationRepositoryPort;

    const emailEnqueueMock = vi.fn();
    const useCases = new OrganizationUseCases(
      orgRepo,
      { record: vi.fn().mockResolvedValue(undefined) } satisfies AuditLogRepositoryPort,
      { enqueue: emailEnqueueMock } satisfies EmailOutboxRepositoryPort,
      'https://app.smt.ci',
    );

    const res = await useCases.addOrInviteMember(OWNER_CTX, {
      id: memberId,
      organizationId: ORG_ID,
      email: 'Comptable@Entreprise.ci',
      role: 'accountant',
    });

    expect(res.status).toBe('added');
    if (res.status === 'added') {
      expect(res.member.userId).toBe(existingUserId);
      expect(res.member.role).toBe('accountant');
    }
    expect(emailEnqueueMock).not.toHaveBeenCalled();
  });

  it('Cas B + Acceptation : crée une invitation 7j + email_outbox puis crée le compte avec PIN fort', async () => {
    const invitationsByHash = new Map<string, OrganizationInvitation>();
    let capturedUrl = '';

    const orgRepo = {
      findUserIdByEmail: vi.fn().mockResolvedValue(null),
      findById: vi.fn().mockResolvedValue({ id: ORG_ID, name: 'Boutique Plateau' }),
      createInvitation: vi
        .fn()
        .mockImplementation(
          async (_ctx: UserRequestContext, data: CreateInvitationData) => {
            const inv: OrganizationInvitation = {
              id: data.id ?? crypto.randomUUID(),
              organizationId: data.organizationId,
              email: data.email,
              fullName: data.fullName ?? null,
              role: data.role,
              status: 'pending',
              invitedBy: OWNER_CTX.userId,
              expiresAt: data.expiresAt,
              acceptedAt: null,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
            invitationsByHash.set(data.tokenHash, inv);
            return inv;
          },
        ),
      findPendingInvitationByTokenHash: vi
        .fn()
        .mockImplementation(async (hash: string) => invitationsByHash.get(hash) ?? null),
      acceptInvitationAndAttachMember: vi.fn().mockResolvedValue({
        id: crypto.randomUUID(),
        organizationId: ORG_ID,
        userId: '55555555-5555-4555-8555-555555555555',
        role: 'employee',
      }),
    } as unknown as OrganizationRepositoryPort;

    const emailOutbox: EmailOutboxRepositoryPort = {
      enqueue: vi.fn().mockImplementation(async (input: { payload: Record<string, unknown> }) => {
        capturedUrl =
          typeof input.payload['invitationUrl'] === 'string'
            ? input.payload['invitationUrl']
            : '';
      }),
    };

    const orgUseCases = new OrganizationUseCases(
      orgRepo,
      { record: vi.fn().mockResolvedValue(undefined) },
      emailOutbox,
      'https://app.smt.ci',
    );

    const inviteRes = await orgUseCases.addOrInviteMember(OWNER_CTX, {
      id: '66666666-6666-4666-8666-666666666666',
      organizationId: ORG_ID,
      email: 'nouveau@entreprise.ci',
      fullName: 'Koné Mariam',
      role: 'employee',
    });

    expect(inviteRes.status).toBe('invited');
    expect(capturedUrl).toMatch(/^https:\/\/app\.smt\.ci\/invitation\?token=/);

    const rawToken = decodeURIComponent(capturedUrl.split('token=')[1]);

    const mockSession: AuthSession = {
      accessToken: 'jwt-new-member',
      refreshToken: 'ref-new-member',
      expiresIn: 3600,
      tokenType: 'bearer',
      user: {
        id: '55555555-5555-4555-8555-555555555555',
        email: 'nouveau@entreprise.ci',
        phone: '+2250701020304',
        fullName: 'Koné Mariam',
        aal: 'aal1',
        factorId: null,
      },
    };

    const authPort = {
      createConfirmedUserWithPin: vi.fn().mockResolvedValue(mockSession),
    } as unknown as AuthPort;

    const authUseCases = new AuthUseCases(
      authPort,
      { record: vi.fn().mockResolvedValue(undefined) },
      emailOutbox,
      orgRepo,
    );

    // Refuse un PIN faible à l'acceptation
    await expect(
      authUseCases.acceptInvitation({
        token: rawToken,
        fullName: 'Koné Mariam',
        pin: '12345',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    // Accepte avec un PIN fort
    const accepted = await authUseCases.acceptInvitation({
      token: rawToken,
      fullName: 'Koné Mariam',
      pin: '48291',
      phone: '+2250701020304',
    });

    expect(accepted.accessToken).toBe('jwt-new-member');
    expect(accepted.organizationId).toBe(ORG_ID);
    expect(accepted.role).toBe('employee');
  });
});

describe('OrganizationRoleGuard — Permissions RBAC', () => {
  function runGuard(
    requiredRoles: Array<'owner' | 'employee' | 'accountant'>,
    actualRole: 'owner' | 'employee' | 'accountant' | null,
  ) {
    const reflector = {
      getAllAndOverride: () => requiredRoles,
    } as unknown as Reflector;

    const orgRepo = {
      findMembership: vi.fn().mockResolvedValue(
        actualRole
          ? { id: 'm1', organizationId: ORG_ID, userId: OWNER_CTX.userId, role: actualRole }
          : null,
      ),
    } as unknown as OrganizationRepositoryPort;

    const guard = new OrganizationRoleGuard(reflector, orgRepo);
    const ctx = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({
          userContext: OWNER_CTX,
          params: { orgId: ORG_ID },
        }),
      }),
    } as unknown as ExecutionContext;

    return guard.canActivate(ctx);
  }

  it('refuse à un employee les routes réservées à owner ou owner|accountant', async () => {
    await expect(runGuard(['owner'], 'employee')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(
      runGuard(['owner', 'accountant'], 'employee'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('autorise accountant sur les routes owner|accountant mais pas owner seul', async () => {
    await expect(runGuard(['owner', 'accountant'], 'accountant')).resolves.toBe(
      true,
    );
    await expect(runGuard(['owner'], 'accountant')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('autorise owner sur toutes les routes protégées', async () => {
    await expect(runGuard(['owner'], 'owner')).resolves.toBe(true);
    await expect(runGuard(['owner', 'accountant'], 'owner')).resolves.toBe(true);
  });
});
