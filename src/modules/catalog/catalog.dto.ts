import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsEmail,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  MinLength,
} from 'class-validator';
import type { StockMovementType } from '../../domain/entities/commercial.entities.js';

export class CreateProductDto {
  @ApiProperty()
  @IsUUID()
  id!: string;

  @ApiPropertyOptional({ example: 'RIZ-25KG' })
  @IsOptional()
  @IsString()
  sku?: string;

  @ApiProperty({ example: 'Sac de riz parfumé 25kg' })
  @IsString()
  @MinLength(2)
  name!: string;

  @ApiPropertyOptional({ example: 'sac' })
  @IsOptional()
  @IsString()
  unit?: string;

  @ApiProperty({ example: 15000 })
  @IsInt()
  @Min(0)
  salePriceXof!: number;

  @ApiProperty({ example: 12500 })
  @IsInt()
  @Min(0)
  purchasePriceXof!: number;
}

export class CreateStockMovementDto {
  @ApiProperty()
  @IsUUID()
  id!: string;

  @ApiProperty()
  @IsUUID()
  productId!: string;

  @ApiProperty({ example: '2026-12-22' })
  @IsDateString()
  movementDate!: string;

  @ApiProperty({ enum: ['in', 'out', 'adjustment'] })
  @IsIn(['in', 'out', 'adjustment'])
  type!: StockMovementType;

  @ApiProperty({ example: 10 })
  @IsNumber()
  quantity!: number;

  @ApiProperty({ example: 12500 })
  @IsInt()
  @Min(0)
  unitCostXof!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreatePartyDto {
  @ApiProperty()
  @IsUUID()
  id!: string;

  @ApiProperty({ example: 'Supermarché Cocody' })
  @IsString()
  @MinLength(2)
  name!: string;

  @ApiPropertyOptional({ example: '+2250701020304' })
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiPropertyOptional({ example: 'contact@client.ci' })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  address?: string;

  @ApiPropertyOptional({ description: 'NCC / Identifiant fiscal' })
  @IsOptional()
  @IsString()
  taxId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}
