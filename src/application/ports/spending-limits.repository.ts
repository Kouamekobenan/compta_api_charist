import type { OrganizationSpendingLimits } from '../../domain/entities/spending-limits.entity.js';
import type { UserRequestContext } from './organization.repository.js';

export interface UpsertSpendingLimitsData {
  organizationId: string;
  dailyLimitXof: number | null;
  weeklyLimitXof: number | null;
  monthlyLimitXof: number | null;
  autoComputeFromDaily: boolean;
}

export interface SpendingLimitsRepositoryPort {
  findByOrganizationId(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<OrganizationSpendingLimits | null>;

  upsert(
    ctx: UserRequestContext,
    data: UpsertSpendingLimitsData,
  ): Promise<OrganizationSpendingLimits>;
}

export const SPENDING_LIMITS_REPOSITORY_PORT = Symbol(
  'SPENDING_LIMITS_REPOSITORY_PORT',
);
