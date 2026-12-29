import { MoneyXof } from '../../../domain/common/money-xof.js';
import { assertValidUuid } from '../../../domain/common/uuid.js';
import {
  computeEffectiveSpendingLimits,
  type EffectiveSpendingLimits,
} from '../../../domain/entities/spending-limits.entity.js';
import type { AuditLogRepositoryPort } from '../../ports/audit-and-email.ports.js';
import type { UserRequestContext } from '../../ports/organization.repository.js';
import type { SpendingLimitsRepositoryPort } from '../../ports/spending-limits.repository.js';

export interface UpsertSpendingLimitsInput {
  dailyLimitXof?: number | null;
  weeklyLimitXof?: number | null;
  monthlyLimitXof?: number | null;
  autoComputeFromDaily?: boolean;
}

export class SpendingLimitsUseCases {
  constructor(
    private readonly repo: SpendingLimitsRepositoryPort,
    private readonly auditLogRepo: AuditLogRepositoryPort,
  ) {}

  async get(
    ctx: UserRequestContext,
    organizationId: string,
    referenceDateIso?: string,
  ): Promise<EffectiveSpendingLimits> {
    const validOrgId = assertValidUuid(organizationId, 'organizationId');
    const existing = await this.repo.findByOrganizationId(ctx, validOrgId);

    if (!existing) {
      return computeEffectiveSpendingLimits(
        {
          organizationId: validOrgId,
          dailyLimitXof: null,
          weeklyLimitXof: null,
          monthlyLimitXof: null,
          autoComputeFromDaily: true,
          updatedBy: null,
          updatedAt: null,
        },
        referenceDateIso,
      );
    }

    return computeEffectiveSpendingLimits(existing, referenceDateIso);
  }

  async upsert(
    ctx: UserRequestContext,
    organizationId: string,
    input: UpsertSpendingLimitsInput,
    referenceDateIso?: string,
  ): Promise<EffectiveSpendingLimits> {
    const validOrgId = assertValidUuid(organizationId, 'organizationId');

    const validateNullableAmount = (
      val: number | null | undefined,
    ): number | null => {
      if (val === undefined || val === null) return null;
      return MoneyXof.nonNegative(val).amount;
    };

    const existing = await this.repo.findByOrganizationId(ctx, validOrgId);

    const dailyLimitXof =
      input.dailyLimitXof !== undefined
        ? validateNullableAmount(input.dailyLimitXof)
        : (existing?.dailyLimitXof ?? null);
    const weeklyLimitXof =
      input.weeklyLimitXof !== undefined
        ? validateNullableAmount(input.weeklyLimitXof)
        : (existing?.weeklyLimitXof ?? null);
    const monthlyLimitXof =
      input.monthlyLimitXof !== undefined
        ? validateNullableAmount(input.monthlyLimitXof)
        : (existing?.monthlyLimitXof ?? null);
    const autoComputeFromDaily =
      input.autoComputeFromDaily ?? existing?.autoComputeFromDaily ?? true;

    const saved = await this.repo.upsert(ctx, {
      organizationId: validOrgId,
      dailyLimitXof,
      weeklyLimitXof,
      monthlyLimitXof,
      autoComputeFromDaily,
    });

    await this.auditLogRepo.record(ctx, {
      actorId: ctx.userId,
      actorRole: 'member',
      organizationId: validOrgId,
      action: 'spending_limits.updated',
      resourceType: 'organization_spending_limits',
      resourceId: validOrgId,
      metadata: {
        dailyLimitXof,
        weeklyLimitXof,
        monthlyLimitXof,
        autoComputeFromDaily,
      },
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    return computeEffectiveSpendingLimits(saved, referenceDateIso);
  }
}
