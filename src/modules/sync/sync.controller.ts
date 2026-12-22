import {
  Body,
  Controller,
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
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { UserRequestContext } from '../../application/ports/organization.repository.js';
import { SyncUseCases } from '../../application/use-cases/sync/sync.use-cases.js';
import { CurrentUserContext } from '../../presentation/decorators/current-user.decorator.js';
import { SupabaseJwtGuard } from '../../presentation/guards/supabase-jwt.guard.js';
import { SyncPushDto } from './sync.dto.js';

@ApiTags('sync')
@ApiBearerAuth('supabase-jwt')
@UseGuards(SupabaseJwtGuard)
@Controller('organizations/:orgId/sync')
export class SyncController {
  constructor(private readonly syncUseCases: SyncUseCases) {}

  @Post('push')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Envoyer un lot d’opérations hors connexion (idempotent, limité à 100 ops, 409 en cas de conflit de version)',
  })
  @ApiResponse({ status: 200, description: 'Lot appliqué ou rejoué de manière idempotente.' })
  @ApiResponse({
    status: 409,
    description: 'Conflit de version détecté : version et snapshot serveur renvoyés sans rien écraser.',
  })
  push(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Body() dto: SyncPushDto,
  ) {
    return this.syncUseCases.pushBatch(ctx, orgId, dto.operations);
  }

  @Get('pull')
  @ApiOperation({
    summary:
      'Récupérer les changements serveur depuis un curseur ISO (suppressions logiques incluses)',
  })
  @ApiQuery({ name: 'cursor', required: false, example: '2026-12-22T00:00:00.000Z' })
  @ApiQuery({ name: 'limit', required: false, example: 200 })
  pull(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limitRaw?: string,
  ) {
    const limit = limitRaw ? Number.parseInt(limitRaw, 10) : 200;
    return this.syncUseCases.pullChanges(
      ctx,
      orgId,
      cursor,
      Number.isNaN(limit) ? 200 : limit,
    );
  }
}
