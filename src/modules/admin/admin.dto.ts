import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  MinLength,
} from 'class-validator';
import {
  ACCOUNT_NATURES,
  type AccountNature,
  SUBSCRIPTION_STATUSES,
  type SubscriptionStatus,
} from '../../domain/value-objects/enums.js';

export class OrgStatusReasonDto {
  @ApiProperty({ example: 'Facture impayée après relances', minLength: 5 })
  @IsString()
  @MinLength(5)
  reason!: string;
}

export class AdjustSubscriptionDto {
  @ApiPropertyOptional({ enum: SUBSCRIPTION_STATUSES })
  @IsOptional()
  @IsIn(SUBSCRIPTION_STATUSES)
  status?: SubscriptionStatus;

  @ApiPropertyOptional({ example: '2027-01-31T23:59:59.000Z' })
  @IsOptional()
  @IsDateString()
  currentPeriodEnd?: string;

  @ApiPropertyOptional({ example: 5000, description: 'Paiement manuel constaté en XOF' })
  @IsOptional()
  @IsInt()
  @Min(0)
  recordManualPaymentXof?: number;

  @ApiProperty({ example: 'Mois offert suite à geste commercial' })
  @IsString()
  @MinLength(3)
  reason!: string;
}

export class CreatePlanDto {
  @ApiProperty({ example: 'SMT_PRO' })
  @IsString()
  @MinLength(2)
  code!: string;

  @ApiProperty({ example: 'SMT Pro Mensuel' })
  @IsString()
  @MinLength(2)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({ example: 10000 })
  @IsInt()
  @Min(0)
  priceXof!: number;

  @ApiProperty({ example: 30 })
  @IsInt()
  @Min(1)
  billingPeriodDays!: number;

  @ApiProperty({ example: 14 })
  @IsInt()
  @Min(0)
  trialDays!: number;

  @ApiProperty({ example: 7 })
  @IsInt()
  @Min(0)
  gracePeriodDays!: number;
}

export class CreateBusinessTypeDto {
  @ApiProperty({ example: 'PHARMACIE' })
  @IsString()
  @MinLength(2)
  code!: string;

  @ApiProperty({ example: 'Pharmacie & Parapharmacie' })
  @IsString()
  @MinLength(2)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;
}

export class CreateAccountTemplateDto {
  @ApiProperty()
  @IsUUID()
  businessTypeId!: string;

  @ApiProperty({ example: 2, description: 'Version du modèle (n’affecte pas les entreprises existantes)' })
  @IsInt()
  @Min(1)
  templateVersion!: number;

  @ApiProperty({ example: '7C' })
  @IsString()
  @MinLength(2)
  smtCode!: string;

  @ApiProperty({ example: 'Autres recettes d’exploitation (7C)' })
  @IsString()
  @MinLength(2)
  label!: string;

  @ApiProperty({ enum: ACCOUNT_NATURES })
  @IsIn(ACCOUNT_NATURES)
  nature!: AccountNature;
}

export class AddAdminTeamMemberDto {
  @ApiProperty()
  @IsUUID()
  userId!: string;

  @ApiProperty({ enum: ['super_admin', 'admin', 'support'] })
  @IsIn(['super_admin', 'admin', 'support'])
  role!: 'super_admin' | 'admin' | 'support';
}
