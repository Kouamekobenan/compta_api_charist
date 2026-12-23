import { DomainError } from '../../../domain/common/domain-error.js';
import { MoneyXof } from '../../../domain/common/money-xof.js';
import { assertValidUuid } from '../../../domain/common/uuid.js';
import {
  ACCOUNT_NATURES,
  type OrganizationStatus,
} from '../../../domain/value-objects/enums.js';
import { SmtCode } from '../../../domain/value-objects/smt-code.js';
import type {
  AdminAccountTemplateInput,
  AdminAdjustSubscriptionInput,
  AdminBusinessTypeInput,
  AdminOrganizationSummary,
  AdminPlanInput,
  AdminRepositoryPort,
} from '../../ports/admin.repository.js';
import type {
  AuditLogRepositoryPort,
  EmailOutboxRepositoryPort,
} from '../../ports/audit-and-email.ports.js';
import type { UserRequestContext } from '../../ports/organization.repository.js';

export class AdminUseCases {
  constructor(
    private readonly adminRepo: AdminRepositoryPort,
    private readonly emailOutboxRepo: EmailOutboxRepositoryPort,
    private readonly auditLogRepo: AuditLogRepositoryPort,
  ) {}

  getSystemHealth(ctx: UserRequestContext) {
    return this.adminRepo.getSystemHealth(ctx);
  }

  listActiveSessions(
    ctx: UserRequestContext,
    onlineWindowMinutes = 15,
    limit = 100,
  ) {
    const safeWindow = Math.min(Math.max(onlineWindowMinutes, 1), 1440);
    const safeLimit = Math.min(Math.max(limit, 1), 500);
    return this.adminRepo.listActiveSessions(ctx, safeWindow, safeLimit);
  }

  getDashboardStats(ctx: UserRequestContext) {
    return this.adminRepo.getDashboardStats(ctx);
  }

  listOrganizations(
    ctx: UserRequestContext,
    params: {
      limit?: number;
      offset?: number;
      status?: OrganizationStatus;
      search?: string;
    },
  ): Promise<AdminOrganizationSummary[]> {
    return this.adminRepo.listOrganizations(ctx, {
      limit: Math.min(Math.max(params.limit ?? 50, 1), 200),
      offset: Math.max(params.offset ?? 0, 0),
      status: params.status,
      search: params.search?.trim() || undefined,
    });
  }

  async suspendOrganization(
    ctx: UserRequestContext,
    organizationId: string,
    reason: string,
  ) {
    const validOrgId = assertValidUuid(organizationId, 'organizationId');
    const cleanReason = reason.trim();
    if (cleanReason.length < 5) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Un motif explicite (minimum 5 caractères) est obligatoire pour suspendre une entreprise.',
      );
    }

    const updated = await this.adminRepo.setOrganizationStatus(
      validOrgId,
      'suspended',
      cleanReason,
    );

    const ownerEmail = await this.adminRepo.findOwnerEmailForOrg(validOrgId);
    if (ownerEmail) {
      await this.emailOutboxRepo.enqueue({
        organizationId: validOrgId,
        toEmail: ownerEmail,
        templateKey: 'suspension',
        payload: { organizationName: updated.name, reason: cleanReason },
      });
    }

    await this.auditLogRepo.record(ctx, {
      actorId: ctx.userId,
      actorRole: 'platform_admin',
      organizationId: validOrgId,
      action: 'admin.organization.suspended',
      resourceType: 'organization',
      resourceId: validOrgId,
      metadata: { reason: cleanReason },
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    return updated;
  }

  async reactivateOrganization(
    ctx: UserRequestContext,
    organizationId: string,
    reason: string,
  ) {
    const validOrgId = assertValidUuid(organizationId, 'organizationId');
    const cleanReason = reason.trim();
    if (cleanReason.length < 5) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Un motif explicite (minimum 5 caractères) est obligatoire pour réactiver une entreprise.',
      );
    }

    const updated = await this.adminRepo.setOrganizationStatus(
      validOrgId,
      'active',
      null,
    );

    const ownerEmail = await this.adminRepo.findOwnerEmailForOrg(validOrgId);
    if (ownerEmail) {
      await this.emailOutboxRepo.enqueue({
        organizationId: validOrgId,
        toEmail: ownerEmail,
        templateKey: 'reactivation',
        payload: { organizationName: updated.name, reason: cleanReason },
      });
    }

    await this.auditLogRepo.record(ctx, {
      actorId: ctx.userId,
      actorRole: 'platform_admin',
      organizationId: validOrgId,
      action: 'admin.organization.reactivated',
      resourceType: 'organization',
      resourceId: validOrgId,
      metadata: { reason: cleanReason },
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    return updated;
  }

  async adjustSubscription(
    ctx: UserRequestContext,
    subscriptionId: string,
    input: AdminAdjustSubscriptionInput,
  ) {
    const validSubId = assertValidUuid(subscriptionId, 'subscriptionId');
    if (input.recordManualPaymentXof !== undefined) {
      MoneyXof.nonNegative(input.recordManualPaymentXof);
    }
    const cleanReason = input.reason.trim();
    if (cleanReason.length < 3) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Un motif est requis pour ajuster un abonnement.',
      );
    }

    const result = await this.adminRepo.adjustSubscription(ctx, validSubId, {
      ...input,
      reason: cleanReason,
    });

    await this.auditLogRepo.record(ctx, {
      actorId: ctx.userId,
      actorRole: 'platform_admin',
      action: 'admin.subscription.adjusted',
      resourceType: 'subscription',
      resourceId: validSubId,
      metadata: {
        status: input.status ?? null,
        currentPeriodEnd: input.currentPeriodEnd ?? null,
        recordManualPaymentXof: input.recordManualPaymentXof ?? null,
        reason: cleanReason,
      },
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    return result;
  }

  listPlans(ctx: UserRequestContext) {
    return this.adminRepo.listPlans(ctx);
  }

  createPlan(ctx: UserRequestContext, input: AdminPlanInput) {
    MoneyXof.nonNegative(input.priceXof);
    return this.adminRepo.createPlan(ctx, {
      ...input,
      code: input.code.trim().toUpperCase(),
      name: input.name.trim(),
    });
  }

  listBusinessTypes(ctx: UserRequestContext) {
    return this.adminRepo.listBusinessTypes(ctx);
  }

  createBusinessType(ctx: UserRequestContext, input: AdminBusinessTypeInput) {
    return this.adminRepo.createBusinessType(ctx, {
      ...input,
      code: input.code.trim().toUpperCase(),
      name: input.name.trim(),
    });
  }

  listAccountTemplates(
    ctx: UserRequestContext,
    businessTypeId?: string,
    templateVersion?: number,
  ) {
    return this.adminRepo.listAccountTemplates(
      ctx,
      businessTypeId
        ? assertValidUuid(businessTypeId, 'businessTypeId')
        : undefined,
      templateVersion,
    );
  }

  createAccountTemplate(
    ctx: UserRequestContext,
    input: AdminAccountTemplateInput,
  ) {
    const businessTypeId = assertValidUuid(
      input.businessTypeId,
      'businessTypeId',
    );
    const smtCode = SmtCode.create(input.smtCode).value;
    if (!ACCOUNT_NATURES.includes(input.nature)) {
      throw new DomainError('VALIDATION_ERROR', 'Nature comptable invalide.');
    }
    if (!Number.isInteger(input.templateVersion) || input.templateVersion < 1) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'La version du plan de comptes doit être un entier >= 1.',
      );
    }
    return this.adminRepo.createAccountTemplate(ctx, {
      ...input,
      businessTypeId,
      smtCode,
      label: input.label.trim(),
    });
  }

  listAuditLogs(ctx: UserRequestContext, limit = 100, action?: string) {
    return this.adminRepo.listAuditLogs(
      ctx,
      Math.min(Math.max(limit, 1), 500),
      action,
    );
  }

  listAdminTeam(ctx: UserRequestContext) {
    return this.adminRepo.listAdminTeam(ctx);
  }

  async addAdminTeamMember(
    ctx: UserRequestContext,
    userId: string,
    role: 'super_admin' | 'admin' | 'support',
  ) {
    const validUserId = assertValidUuid(userId, 'userId');
    const created = await this.adminRepo.addAdminTeamMember(
      ctx,
      validUserId,
      role,
    );

    await this.auditLogRepo.record(ctx, {
      actorId: ctx.userId,
      actorRole: 'platform_admin',
      action: 'admin.team.added',
      resourceType: 'platform_admin',
      resourceId: validUserId,
      metadata: { role },
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    return created;
  }

  listEmailOutbox(ctx: UserRequestContext, limit = 50) {
    return this.adminRepo.listEmailOutbox(
      ctx,
      Math.min(Math.max(limit, 1), 200),
    );
  }
}
