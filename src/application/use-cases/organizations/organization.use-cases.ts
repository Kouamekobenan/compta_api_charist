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
import type { AuditLogRepositoryPort } from '../../ports/audit-and-email.ports.js';
import type {
  AddMemberData,
  CreateOrganizationData,
  OrganizationRepositoryPort,
  UpdateOrganizationData,
  UserRequestContext,
} from '../../ports/organization.repository.js';

export class OrganizationUseCases {
  constructor(
    private readonly orgRepo: OrganizationRepositoryPort,
    private readonly auditLogRepo: AuditLogRepositoryPort,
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

  async addMember(
    ctx: UserRequestContext,
    input: AddMemberData,
  ): Promise<Membership> {
    const id = assertValidUuid(input.id, 'id');
    const organizationId = assertValidUuid(
      input.organizationId,
      'organizationId',
    );
    const userId = assertValidUuid(input.userId, 'userId');

    if (!MEMBERSHIP_ROLES.includes(input.role)) {
      throw new DomainError('VALIDATION_ERROR', 'Rôle membre invalide.');
    }

    const membership = await this.orgRepo.addMember(ctx, {
      id,
      organizationId,
      userId,
      role: input.role,
    });

    await this.auditLogRepo.record(ctx, {
      actorId: ctx.userId,
      actorRole: 'owner',
      organizationId,
      action: 'membership.added',
      resourceType: 'membership',
      resourceId: membership.id,
      metadata: { targetUserId: userId, role: input.role },
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    return membership;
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
