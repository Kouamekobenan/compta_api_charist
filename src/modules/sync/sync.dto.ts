import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  MAX_SYNC_BATCH_SIZE,
  SYNCABLE_ENTITY_TYPES,
  type SyncableEntityType,
  type SyncAction,
} from '../../application/ports/sync.repository.js';

export class SyncOperationDto {
  @ApiProperty({ description: 'UUID unique de l’opération (clé d’idempotence)' })
  @IsUUID()
  operationId!: string;

  @ApiProperty({ enum: SYNCABLE_ENTITY_TYPES })
  @IsIn(SYNCABLE_ENTITY_TYPES)
  entityType!: SyncableEntityType;

  @ApiProperty({ description: 'UUID de l’entité créé par le client' })
  @IsUUID()
  entityId!: string;

  @ApiProperty({ enum: ['create', 'update', 'delete'] })
  @IsIn(['create', 'update', 'delete'])
  action!: SyncAction;

  @ApiPropertyOptional({
    description: 'Version connue du client (obligatoire pour update et delete)',
    example: 1,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  baseVersion?: number;

  @ApiProperty({ type: 'object', additionalProperties: true })
  @IsObject()
  payload!: Record<string, unknown>;
}

export class SyncPushDto {
  @ApiProperty({ type: [SyncOperationDto], maxItems: MAX_SYNC_BATCH_SIZE })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_SYNC_BATCH_SIZE)
  @ValidateNested({ each: true })
  @Type(() => SyncOperationDto)
  operations!: SyncOperationDto[];
}
