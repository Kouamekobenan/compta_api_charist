import { Body, Controller, Get, Param, Put, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, Min, ValidateIf } from 'class-validator';
import type { UserRequestContext } from '../../application/ports/organization.repository.js';
import { SpendingLimitsUseCases } from '../../application/use-cases/ledger/spending-limits.use-cases.js';
import type { EffectiveSpendingLimits } from '../../domain/entities/spending-limits.entity.js';
import { CurrentUserContext } from '../../presentation/decorators/current-user.decorator.js';
import { OrgRoles } from '../../presentation/decorators/org-roles.decorator.js';
import { OrganizationRoleGuard } from '../../presentation/guards/organization-role.guard.js';
import { SupabaseJwtGuard } from '../../presentation/guards/supabase-jwt.guard.js';

export class UpsertSpendingLimitsDto {
  @ApiPropertyOptional({
    example: 5000,
    nullable: true,
    description: 'Plafond journalier en XOF (>= 0 ou null pour désactiver)',
  })
  @IsOptional()
  @ValidateIf((_obj, value) => value !== null)
  @IsInt()
  @Min(0)
  dailyLimitXof?: number | null;

  @ApiPropertyOptional({
    example: 35000,
    nullable: true,
    description:
      'Plafond hebdomadaire en XOF (null = calculé automatiquement depuis dailyLimitXof * 7 si autoComputeFromDaily=true)',
  })
  @IsOptional()
  @ValidateIf((_obj, value) => value !== null)
  @IsInt()
  @Min(0)
  weeklyLimitXof?: number | null;

  @ApiPropertyOptional({
    example: 155000,
    nullable: true,
    description:
      'Plafond mensuel en XOF (null = calculé automatiquement depuis dailyLimitXof * nbJoursDuMois si autoComputeFromDaily=true)',
  })
  @IsOptional()
  @ValidateIf((_obj, value) => value !== null)
  @IsInt()
  @Min(0)
  monthlyLimitXof?: number | null;

  @ApiPropertyOptional({
    default: true,
    description:
      'Calcule automatiquement les plafonds semaine (×7) et mois (×nbJours) depuis dailyLimitXof lorsqu’ils sont null',
  })
  @IsOptional()
  @IsBoolean()
  autoComputeFromDaily?: boolean;
}

export class SpendingLimitsResponseDto implements EffectiveSpendingLimits {
  @ApiProperty()
  organizationId!: string;

  @ApiPropertyOptional({ nullable: true, example: 5000 })
  dailyLimitXof!: number | null;

  @ApiPropertyOptional({ nullable: true, example: 35000 })
  weeklyLimitXof!: number | null;

  @ApiPropertyOptional({ nullable: true, example: 155000 })
  monthlyLimitXof!: number | null;

  @ApiProperty({ example: 5000 })
  effectiveDailyLimitXof!: number;

  @ApiProperty({ example: 35000 })
  effectiveWeeklyLimitXof!: number;

  @ApiProperty({ example: 155000 })
  effectiveMonthlyLimitXof!: number;

  @ApiProperty({ example: true })
  autoComputeFromDaily!: boolean;

  @ApiPropertyOptional({ nullable: true })
  updatedAt!: string | null;
}

@ApiTags('spending-limits')
@ApiBearerAuth('supabase-jwt')
@UseGuards(SupabaseJwtGuard, OrganizationRoleGuard)
@Controller('organizations/:orgId/spending-limits')
export class SpendingLimitsController {
  constructor(
    private readonly spendingLimitsUseCases: SpendingLimitsUseCases,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      'Consulter les plafonds de dépenses (jour / semaine / mois) de l’entreprise (retourne null/0 si non configurés, jamais 404)',
  })
  @ApiOkResponse({ type: SpendingLimitsResponseDto })
  get(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
  ): Promise<EffectiveSpendingLimits> {
    return this.spendingLimitsUseCases.get(ctx, orgId);
  }

  @Put()
  @OrgRoles('owner', 'accountant')
  @ApiOperation({
    summary:
      'Définir ou mettre à jour les plafonds de dépenses — owner et accountant uniquement',
  })
  @ApiOkResponse({ type: SpendingLimitsResponseDto })
  upsert(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Body() dto: UpsertSpendingLimitsDto,
  ): Promise<EffectiveSpendingLimits> {
    return this.spendingLimitsUseCases.upsert(ctx, orgId, {
      dailyLimitXof: dto.dailyLimitXof,
      weeklyLimitXof: dto.weeklyLimitXof,
      monthlyLimitXof: dto.monthlyLimitXof,
      autoComputeFromDaily: dto.autoComputeFromDaily,
    });
  }
}
