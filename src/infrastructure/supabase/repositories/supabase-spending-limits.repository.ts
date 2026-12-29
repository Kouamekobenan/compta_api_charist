import { Injectable } from '@nestjs/common';
import type { UserRequestContext } from '../../../application/ports/organization.repository.js';
import type {
  SpendingLimitsRepositoryPort,
  UpsertSpendingLimitsData,
} from '../../../application/ports/spending-limits.repository.js';
import { DomainError } from '../../../domain/common/domain-error.js';
import type { OrganizationSpendingLimits } from '../../../domain/entities/spending-limits.entity.js';
import { SupabaseUserClientFactory } from '../supabase-clients.js';

interface SpendingLimitsRow {
  organization_id: string;
  daily_limit_xof: number | null;
  weekly_limit_xof: number | null;
  monthly_limit_xof: number | null;
  auto_compute_from_daily: boolean;
  updated_by: string | null;
  updated_at: string;
}

@Injectable()
export class SupabaseSpendingLimitsRepository
  implements SpendingLimitsRepositoryPort
{
  constructor(private readonly clientFactory: SupabaseUserClientFactory) {}

  async findByOrganizationId(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<OrganizationSpendingLimits | null> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('organization_spending_limits')
      .select('*')
      .eq('organization_id', organizationId)
      .maybeSingle<SpendingLimitsRow>();

    if (error) {
      throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    }
    return data ? this.mapRow(data) : null;
  }

  async upsert(
    ctx: UserRequestContext,
    data: UpsertSpendingLimitsData,
  ): Promise<OrganizationSpendingLimits> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data: row, error } = await client
      .from('organization_spending_limits')
      .upsert(
        {
          organization_id: data.organizationId,
          daily_limit_xof: data.dailyLimitXof,
          weekly_limit_xof: data.weeklyLimitXof,
          monthly_limit_xof: data.monthlyLimitXof,
          auto_compute_from_daily: data.autoComputeFromDaily,
          updated_by: ctx.userId,
        },
        { onConflict: 'organization_id' },
      )
      .select('*')
      .single<SpendingLimitsRow>();

    if (error || !row) {
      throw new DomainError(
        'FORBIDDEN',
        error?.message ?? 'Impossible d’enregistrer les plafonds de dépenses.',
      );
    }
    return this.mapRow(row);
  }

  private mapRow(r: SpendingLimitsRow): OrganizationSpendingLimits {
    return {
      organizationId: r.organization_id,
      dailyLimitXof:
        r.daily_limit_xof !== null ? Number(r.daily_limit_xof) : null,
      weeklyLimitXof:
        r.weekly_limit_xof !== null ? Number(r.weekly_limit_xof) : null,
      monthlyLimitXof:
        r.monthly_limit_xof !== null ? Number(r.monthly_limit_xof) : null,
      autoComputeFromDaily: r.auto_compute_from_daily,
      updatedBy: r.updated_by,
      updatedAt: r.updated_at,
    };
  }
}
