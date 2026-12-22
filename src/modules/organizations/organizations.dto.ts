import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, MinLength } from 'class-validator';
import {
  MEMBERSHIP_ROLES,
  type MembershipRole,
} from '../../domain/value-objects/enums.js';

export class CreateOrganizationDto {
  @ApiProperty({ description: 'UUID généré par le client (PWA hors connexion)' })
  @IsUUID()
  id!: string;

  @ApiProperty({ description: 'UUID du membership propriétaire généré par le client' })
  @IsUUID()
  membershipId!: string;

  @ApiProperty({ example: 'Établissements Kouamé & Fils' })
  @IsString()
  @MinLength(2)
  name!: string;

  @ApiProperty({ description: 'UUID du type de commerce (business_types)' })
  @IsUUID()
  businessTypeId!: string;

  @ApiPropertyOptional({ example: 'Régime de l’Entreprenant' })
  @IsOptional()
  @IsString()
  taxRegime?: string;

  @ApiPropertyOptional({ example: 'CI-ABJ-2026-A-12345' })
  @IsOptional()
  @IsString()
  rccm?: string;

  @ApiPropertyOptional({ example: '2601234A' })
  @IsOptional()
  @IsString()
  ncc?: string;
}

export class UpdateOrganizationDto {
  @ApiPropertyOptional({ example: 'Établissements Kouamé SARL' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  taxRegime?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  rccm?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  ncc?: string;
}

export class AddMemberDto {
  @ApiProperty({ description: 'UUID généré par le client' })
  @IsUUID()
  id!: string;

  @ApiProperty({ description: 'UUID de l’utilisateur à associer' })
  @IsUUID()
  userId!: string;

  @ApiProperty({ enum: MEMBERSHIP_ROLES })
  @IsIn(MEMBERSHIP_ROLES)
  role!: MembershipRole;
}

export class UpdateMemberRoleDto {
  @ApiProperty({ enum: MEMBERSHIP_ROLES })
  @IsIn(MEMBERSHIP_ROLES)
  role!: MembershipRole;
}
