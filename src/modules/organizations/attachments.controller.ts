import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import { IsIn, IsInt, IsString, IsUUID, Max, Min, MinLength } from 'class-validator';
import {
  ALLOWED_ATTACHMENT_ENTITY_TYPES,
  ALLOWED_ATTACHMENT_MIME_TYPES,
  MAX_ATTACHMENT_SIZE_BYTES,
} from '../../application/ports/attachments.repository.js';
import type { UserRequestContext } from '../../application/ports/organization.repository.js';
import { AttachmentsUseCases } from '../../application/use-cases/organizations/attachments.use-cases.js';
import { CurrentUserContext } from '../../presentation/decorators/current-user.decorator.js';
import { SupabaseJwtGuard } from '../../presentation/guards/supabase-jwt.guard.js';

export class RequestUploadUrlDto {
  @ApiProperty({ description: 'UUID de la pièce justificative généré par le client' })
  @IsUUID()
  id!: string;

  @ApiProperty({ enum: ALLOWED_ATTACHMENT_ENTITY_TYPES })
  @IsIn(ALLOWED_ATTACHMENT_ENTITY_TYPES)
  entityType!: string;

  @ApiProperty({ description: 'UUID de l’écriture, facture, commande, inventaire ou transfert' })
  @IsUUID()
  entityId!: string;

  @ApiProperty({ example: 'recu_loyer_decembre.pdf' })
  @IsString()
  @MinLength(1)
  fileName!: string;

  @ApiProperty({ enum: ALLOWED_ATTACHMENT_MIME_TYPES })
  @IsIn(ALLOWED_ATTACHMENT_MIME_TYPES)
  mimeType!: string;

  @ApiProperty({ example: 245000, maximum: MAX_ATTACHMENT_SIZE_BYTES })
  @IsInt()
  @Min(1)
  @Max(MAX_ATTACHMENT_SIZE_BYTES)
  sizeBytes!: number;
}

@ApiTags('attachments')
@ApiBearerAuth('supabase-jwt')
@UseGuards(SupabaseJwtGuard)
@Controller('organizations/:orgId/attachments')
export class AttachmentsController {
  constructor(private readonly attachmentsUseCases: AttachmentsUseCases) {}

  @Post('upload-url')
  @ApiOperation({
    summary:
      'Enregistrer une pièce justificative et obtenir une URL signée d’upload Supabase Storage (JPEG, PNG, WEBP, PDF ≤ 10 Mo)',
  })
  requestUploadUrl(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Body() dto: RequestUploadUrlDto,
  ) {
    return this.attachmentsUseCases.requestUploadUrl(ctx, {
      id: dto.id,
      organizationId: orgId,
      entityType: dto.entityType,
      entityId: dto.entityId,
      fileName: dto.fileName,
      mimeType: dto.mimeType,
      sizeBytes: dto.sizeBytes,
    });
  }

  @Get()
  @ApiOperation({ summary: 'Lister les pièces justificatives de l’entreprise (RLS)' })
  list(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Query('entityType') entityType?: string,
    @Query('entityId') entityId?: string,
  ) {
    return this.attachmentsUseCases.list(ctx, orgId, entityType, entityId);
  }

  @Get(':attachmentId/download-url')
  @ApiOperation({
    summary: 'Obtenir une URL signée temporaire (5 min) de téléchargement (RLS)',
  })
  getDownloadUrl(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Param('attachmentId') attachmentId: string,
  ) {
    return this.attachmentsUseCases.getDownloadUrl(ctx, orgId, attachmentId);
  }

  @Delete(':attachmentId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Supprimer logiquement une pièce justificative' })
  remove(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Param('attachmentId') attachmentId: string,
  ) {
    return this.attachmentsUseCases.softDelete(ctx, orgId, attachmentId);
  }
}
