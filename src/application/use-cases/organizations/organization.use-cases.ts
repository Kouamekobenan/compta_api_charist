import { createHash, randomBytes } from 'node:crypto';
import { DomainError } from '../../../domain/common/domain-error.js';
import { assertValidUuid } from '../../../domain/common/uuid.js';
import type {
  Membership,
  Organization,
} from '../../../domain/entities/core.entities.js';
import {
  MEMBERSHIP_ROLES,
  type MembershipRole,
} from '../../../domain/value-objects/enums.js';
import type {
  AuditLogRepositoryPort,
  EmailOutboxRepositoryPort,
} from '../../ports/audit-and-email.ports.js';
import type {
  CreateOrganizationData,
  OrganizationInvitation,
  OrganizationRepositoryPort,
  UpdateOrganizationData,
  UserRequestContext,
} from '../../ports/organization.repository.js';

export interface InviteOrAddMemberInput {
  id: string;
  organizationId: string;
  role: MembershipRole;
  email?: string;
  fullName?: string;
  userId?: string;
}

export type InviteOrAddMemberResult =
  | { status: 'added'; member: Membership }
  | { status: 'invited'; invitation: OrganizationInvitation };

const INVITATION_TTL_DAYS = 7;

export class OrganizationUseCases {
  constructor(
    private readonly orgRepo: OrganizationRepositoryPort,
    private readonly auditLogRepo: AuditLogRepositoryPort,
    private readonly emailOutboxRepo?: EmailOutboxRepositoryPort,
    private readonly frontendUrl = 'http://localhost:3001',
  ) {}

  async createOrganization(
    ctx: UserRequestContext,
    input: CreateOrganizationData,
  ): Promise<Organization> {
    const id = assertValidUuid(input.id, 'id');
    const membershipId = assertValidUuid(input.membershipId, 'membershipId');
    const businessTypeId = assertValidUuid(
      input.businessTypeId,
      'businessTypeId',
    );
    const name = input.name.trim();

    if (name.length < 2) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Le nom de l’entreprise doit contenir au moins 2 caractères.',
      );
    }

    const organization = await this.orgRepo.createWithOwner(ctx, {
      ...input,
      id,
      membershipId,
      businessTypeId,
      name,
    });

    await this.auditLogRepo.record(ctx, {
      actorId: ctx.userId,
      actorRole: 'owner',
      organizationId: organization.id,
      action: 'organization.created',
      resourceType: 'organization',
      resourceId: organization.id,
      metadata: { name: organization.name },
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    return organization;
  }

  async listMyOrganizations(ctx: UserRequestContext): Promise<Organization[]> {
    return this.orgRepo.listForUser(ctx);
  }

  async getOrganization(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<Organization> {
    const validOrgId = assertValidUuid(organizationId, 'organizationId');
    const org = await this.orgRepo.findById(ctx, validOrgId);
    if (!org) {
      throw new DomainError(
        'NOT_FOUND',
        'Entreprise introuvable ou accès refusé.',
      );
    }
    return org;
  }

  async updateOrganization(
    ctx: UserRequestContext,
    organizationId: string,
    data: UpdateOrganizationData,
  ): Promise<Organization> {
    const validOrgId = assertValidUuid(organizationId, 'organizationId');
    return this.orgRepo.update(ctx, validOrgId, data);
  }

  async listMembers(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<Membership[]> {
    const validOrgId = assertValidUuid(organizationId, 'organizationId');
    return this.orgRepo.listMembers(ctx, validOrgId);
  }

  async addOrInviteMember(
    ctx: UserRequestContext,
    input: InviteOrAddMemberInput,
  ): Promise<InviteOrAddMemberResult> {
    const id = assertValidUuid(input.id, 'id');
    const organizationId = assertValidUuid(
      input.organizationId,
      'organizationId',
    );

    if (!MEMBERSHIP_ROLES.includes(input.role)) {
      throw new DomainError('VALIDATION_ERROR', 'Rôle membre invalide.');
    }

    if (!input.email && !input.userId) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Veuillez renseigner une adresse e-mail (ou un userId).',
      );
    }

    // Rétrocompatibilité si userId est fourni directement
    let resolvedUserId: string | null = input.userId
      ? assertValidUuid(input.userId, 'userId')
      : null;

    const normalizedEmail = input.email?.trim().toLowerCase();
    if (!resolvedUserId && normalizedEmail) {
      if (!normalizedEmail.includes('@')) {
        throw new DomainError('VALIDATION_ERROR', 'Adresse e-mail invalide.');
      }
      resolvedUserId = await this.orgRepo.findUserIdByEmail(normalizedEmail);
    }

    // Cas A : compte déjà existant -> association immédiate dans memberships
    if (resolvedUserId) {
      const member = await this.orgRepo.addMember(ctx, {
        id,
        organizationId,
        userId: resolvedUserId,
        role: input.role,
      });

      await this.auditLogRepo.record(ctx, {
        actorId: ctx.userId,
        actorRole: 'owner',
        organizationId,
        action: 'membership.added',
        resourceType: 'membership',
        resourceId: member.id,
        metadata: {
          targetUserId: resolvedUserId,
          email: normalizedEmail ?? null,
          role: input.role,
        },
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      });

      return { status: 'added', member };
    }

    // Cas B : aucun compte existant -> création d'invitation (valable 7 jours) + email_outbox
    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(
      Date.now() + INVITATION_TTL_DAYS * 86_400_000,
    ).toISOString();

    const invitation = await this.orgRepo.createInvitation(ctx, {
      id,
      organizationId,
      email: normalizedEmail!,
      fullName: input.fullName?.trim() || null,
      role: input.role,
      tokenHash,
      expiresAt,
    });

    const org = await this.orgRepo.findById(ctx, organizationId);
    const baseFrontend = this.frontendUrl.replace(/\/+$/, '');
    const invitationUrl = `${baseFrontend}/invitation?token=${encodeURIComponent(rawToken)}`;

    if (this.emailOutboxRepo) {
      await this.emailOutboxRepo.enqueue({
        organizationId,
        toEmail: normalizedEmail!,
        templateKey: 'invitation_membre',
        payload: {
          organizationName: org?.name ?? 'Votre entreprise',
          role: input.role,
          fullName: input.fullName?.trim() ?? '',
          invitationUrl,
          expiresAt,
        },
      });
    }

    await this.auditLogRepo.record(ctx, {
      actorId: ctx.userId,
      actorRole: 'owner',
      organizationId,
      action: 'membership.invited',
      resourceType: 'organization_invitation',
      resourceId: invitation.id,
      metadata: { email: normalizedEmail, role: input.role, expiresAt },
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    return { status: 'invited', invitation };
  }

  async listPendingInvitations(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<OrganizationInvitation[]> {
    return this.orgRepo.listPendingInvitations(
      ctx,
      assertValidUuid(organizationId, 'organizationId'),
    );
  }

  async cancelInvitation(
    ctx: UserRequestContext,
    organizationId: string,
    invitationId: string,
  ): Promise<void> {
    const validOrgId = assertValidUuid(organizationId, 'organizationId');
    const validInvId = assertValidUuid(invitationId, 'invitationId');

    await this.orgRepo.cancelInvitation(ctx, validOrgId, validInvId);

    await this.auditLogRepo.record(ctx, {
      actorId: ctx.userId,
      actorRole: 'owner',
      organizationId: validOrgId,
      action: 'membership.invitation_cancelled',
      resourceType: 'organization_invitation',
      resourceId: validInvId,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });
  }

  async updateMemberRole(
    ctx: UserRequestContext,
    organizationId: string,
    membershipId: string,
    role: MembershipRole,
  ): Promise<Membership> {
    const validOrgId = assertValidUuid(organizationId, 'organizationId');
    const validMemberId = assertValidUuid(membershipId, 'membershipId');

    if (!MEMBERSHIP_ROLES.includes(role)) {
      throw new DomainError('VALIDATION_ERROR', 'Rôle membre invalide.');
    }

    const updated = await this.orgRepo.updateMemberRole(
      ctx,
      validOrgId,
      validMemberId,
      role,
    );

    await this.auditLogRepo.record(ctx, {
      actorId: ctx.userId,
      actorRole: 'owner',
      organizationId: validOrgId,
      action: 'membership.role_changed',
      resourceType: 'membership',
      resourceId: validMemberId,
      metadata: { newRole: role },
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    return updated;
  }

  async removeMember(
    ctx: UserRequestContext,
    organizationId: string,
    membershipId: string,
  ): Promise<void> {
    const validOrgId = assertValidUuid(organizationId, 'organizationId');
    const validMemberId = assertValidUuid(membershipId, 'membershipId');

    await this.orgRepo.softDeleteMember(ctx, validOrgId, validMemberId);

    await this.auditLogRepo.record(ctx, {
      actorId: ctx.userId,
      actorRole: 'owner',
      organizationId: validOrgId,
      action: 'membership.removed',
      resourceType: 'membership',
      resourceId: validMemberId,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });
  }
}
