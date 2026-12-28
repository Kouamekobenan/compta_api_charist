import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  MinLength,
} from 'class-validator';
import {
  ACCOUNT_NATURES,
  type AccountNature,
  PAYMENT_SUPPORT_TYPES,
  type PaymentSupportType,
} from '../../domain/value-objects/enums.js';

export class CreateAccountDto {
  @ApiProperty()
  @IsUUID()
  id!: string;

  @ApiProperty({ example: '7C', description: 'Tous les codes SMT y compris 7C et 7D' })
  @IsString()
  @MinLength(2)
  smtCode!: string;

  @ApiProperty({ example: 'Autres recettes d’exploitation' })
  @IsString()
  @MinLength(2)
  label!: string;

  @ApiProperty({ enum: ACCOUNT_NATURES })
  @IsIn(ACCOUNT_NATURES)
  nature!: AccountNature;
}

export class CreatePaymentSupportDto {
  @ApiProperty()
  @IsUUID()
  id!: string;

  @ApiProperty({ example: 'Caisse principale' })
  @IsString()
  @MinLength(2)
  name!: string;

  @ApiProperty({ enum: PAYMENT_SUPPORT_TYPES })
  @IsIn(PAYMENT_SUPPORT_TYPES)
  type!: PaymentSupportType;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  allowNegative?: boolean;
}

export class UpdatePaymentSupportDto {
  @ApiPropertyOptional({ example: 'Wave Boutique' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allowNegative?: boolean;

  @ApiPropertyOptional({ description: 'Passer à false pour désactiver un support ayant déjà des écritures' })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateFiscalYearDto {
  @ApiProperty()
  @IsUUID()
  id!: string;

  @ApiProperty({ example: 'Exercice 2026' })
  @IsString()
  @MinLength(2)
  label!: string;

  @ApiProperty({ example: '2026-01-01' })
  @IsDateString()
  startDate!: string;

  @ApiProperty({ example: '2026-12-31' })
  @IsDateString()
  endDate!: string;
}

export class UpsertOpeningBalanceDto {
  @ApiProperty()
  @IsUUID()
  id!: string;

  @ApiProperty({ example: 0 })
  @IsInt()
  openingCapitalXof!: number;

  @ApiProperty({ example: {} })
  @IsObject()
  openingCashBySupport!: Record<string, number>;

  @ApiProperty({ example: 0 })
  @IsInt()
  @Min(0)
  openingStockXof!: number;

  @ApiProperty({ example: 0 })
  @IsInt()
  @Min(0)
  openingReceivablesXof!: number;

  @ApiProperty({ example: 0 })
  @IsInt()
  @Min(0)
  openingPayablesXof!: number;

  @ApiProperty({ example: 0 })
  @IsInt()
  @Min(0)
  openingEquipmentXof!: number;

  @ApiProperty({ example: 0 })
  @IsInt()
  @Min(0)
  openingLoansXof!: number;
}

export class CreateTransactionDto {
  @ApiProperty()
  @IsUUID()
  id!: string;

  @ApiProperty()
  @IsUUID()
  fiscalYearId!: string;

  @ApiProperty({ example: '2026-06-15' })
  @IsDateString()
  entryDate!: string;

  @ApiPropertyOptional({ example: 'P-2026-001' })
  @IsOptional()
  @IsString()
  pieceNumber?: string;

  @ApiProperty({ example: 'Vente marchandises au comptant' })
  @IsString()
  @MinLength(2)
  label!: string;

  @ApiProperty()
  @IsUUID()
  paymentSupportId!: string;

  @ApiProperty({ enum: ['in', 'out'] })
  @IsIn(['in', 'out'])
  direction!: 'in' | 'out';

  @ApiProperty()
  @IsUUID()
  accountId!: string;

  @ApiProperty({ example: 93000, description: 'Montant entier en XOF (> 0)' })
  @IsInt()
  @Min(1)
  amountXof!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  invoiceId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  supplierId?: string;
}

export class ReverseTransactionDto {
  @ApiProperty({ description: 'UUID de l’écriture inverse généré par le client' })
  @IsUUID()
  reversalId!: string;

  @ApiPropertyOptional({ example: 'Erreur de saisie du montant' })
  @IsOptional()
  @IsString()
  reason?: string;
}

export class CreateTransferDto {
  @ApiProperty()
  @IsUUID()
  id!: string;

  @ApiProperty()
  @IsUUID()
  fiscalYearId!: string;

  @ApiProperty({ example: '2026-06-16' })
  @IsDateString()
  transferDate!: string;

  @ApiProperty()
  @IsUUID()
  fromSupportId!: string;

  @ApiProperty()
  @IsUUID()
  toSupportId!: string;

  @ApiProperty({ example: 50000 })
  @IsInt()
  @Min(1)
  amountXof!: number;

  @ApiProperty({ example: 'Dépôt caisse vers Orange Money' })
  @IsString()
  @MinLength(2)
  label!: string;

  @ApiProperty()
  @IsUUID()
  outTransactionId!: string;

  @ApiProperty()
  @IsUUID()
  inTransactionId!: string;

  @ApiProperty({ description: 'UUID du compte de virement interne (ex: code 58)' })
  @IsUUID()
  transferAccountId!: string;
}

export class UpsertInventoryDto {
  @ApiProperty()
  @IsUUID()
  id!: string;

  @ApiProperty({ example: '2026-12-31' })
  @IsDateString()
  inventoryDate!: string;

  @ApiProperty({ example: 80000 })
  @IsInt()
  @Min(0)
  closingStockXof!: number;

  @ApiProperty({ example: 0 })
  @IsInt()
  @Min(0)
  closingReceivablesXof!: number;

  @ApiProperty({ example: 0 })
  @IsInt()
  @Min(0)
  closingPayablesXof!: number;

  @ApiProperty({ example: 0 })
  @IsInt()
  @Min(0)
  closingEquipmentXof!: number;

  @ApiProperty({ example: 0 })
  @IsInt()
  @Min(0)
  depreciationXof!: number;

  @ApiProperty({ example: 0 })
  @IsInt()
  @Min(0)
  closingLoansXof!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

export class CloseFiscalYearDto {
  @ApiProperty({
    description:
      'Confirmation que toutes les opérations hors connexion ont été synchronisées',
    example: true,
  })
  @IsBoolean()
  allOfflineOperationsSynced!: boolean;

  @ApiProperty({ description: 'UUID du nouvel exercice N+1 créé par le client' })
  @IsUUID()
  nextFiscalYearId!: string;

  @ApiProperty({ description: 'UUID de la situation d’ouverture N+1 créé par le client' })
  @IsUUID()
  nextOpeningBalanceId!: string;

  @ApiProperty({ example: 'Exercice 2027' })
  @IsString()
  @MinLength(2)
  nextFiscalYearLabel!: string;

  @ApiProperty({ example: '2027-01-01' })
  @IsDateString()
  nextStartDate!: string;

  @ApiProperty({ example: '2027-12-31' })
  @IsDateString()
  nextEndDate!: string;
}
