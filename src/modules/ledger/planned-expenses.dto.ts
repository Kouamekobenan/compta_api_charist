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
  PLANNED_EXPENSE_RECURRENCES,
  type PlannedExpenseRecurrence,
} from '../../domain/entities/planned-expense.entity.js';

export class CreatePlannedExpenseDto {
  @ApiProperty({ description: 'UUID généré par le client' })
  @IsUUID()
  id!: string;

  @ApiProperty()
  @IsUUID()
  fiscalYearId!: string;

  @ApiProperty({ example: '2026-12-30', description: 'Date d’échéance prévue (YYYY-MM-DD)' })
  @IsDateString()
  dueDate!: string;

  @ApiProperty({ example: 'Loyer boutique janvier' })
  @IsString()
  @MinLength(2)
  label!: string;

  @ApiProperty({ description: 'UUID du compte SMT (ex: 62 Loyer)' })
  @IsUUID()
  accountId!: string;

  @ApiProperty({ description: 'UUID du support de paiement prévu' })
  @IsUUID()
  paymentSupportId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @ApiProperty({ example: 150000, description: 'Montant prévu entier en XOF (> 0)' })
  @IsInt()
  @Min(1)
  plannedAmountXof!: number;

  @ApiPropertyOptional({
    enum: PLANNED_EXPENSE_RECURRENCES,
    default: 'none',
    description: 'Fréquence : none, daily (jour), weekly (semaine), monthly, quarterly, yearly',
  })
  @IsOptional()
  @IsIn(PLANNED_EXPENSE_RECURRENCES)
  recurrence?: PlannedExpenseRecurrence;

  @ApiPropertyOptional({ example: '2027-12-31' })
  @IsOptional()
  @IsDateString()
  recurrenceEndDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdatePlannedExpenseDto {
  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  label?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  accountId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  paymentSupportId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @ApiPropertyOptional({ example: 160000 })
  @IsOptional()
  @IsInt()
  @Min(1)
  plannedAmountXof?: number;

  @ApiPropertyOptional({ enum: PLANNED_EXPENSE_RECURRENCES })
  @IsOptional()
  @IsIn(PLANNED_EXPENSE_RECURRENCES)
  recurrence?: PlannedExpenseRecurrence;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  recurrenceEndDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

export class ConfirmPlannedExpenseDto {
  @ApiProperty({
    description: 'UUID de la vraie écriture comptable qui va être créée dans transactions',
  })
  @IsUUID()
  transactionId!: string;

  @ApiPropertyOptional({
    example: 147500,
    description: 'Montant réellement payé en XOF (si différent du montant prévu)',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  actualAmountXof?: number;

  @ApiPropertyOptional({
    example: '2026-12-28',
    description: 'Date réelle du paiement (par défaut aujourd’hui)',
  })
  @IsOptional()
  @IsDateString()
  actualDate?: string;

  @ApiPropertyOptional({
    description: 'Support réellement utilisé (si différent du support prévu)',
  })
  @IsOptional()
  @IsUUID()
  actualPaymentSupportId?: string;

  @ApiPropertyOptional({ example: 'REC-2026-104' })
  @IsOptional()
  @IsString()
  pieceNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  label?: string;
}
