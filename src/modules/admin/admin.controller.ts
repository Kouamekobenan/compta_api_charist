import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { UserRequestContext } from '../../application/ports/organization.repository.js';
import { AdminUseCases } from '../../application/use-cases/admin/admin.use-cases.js';
import { EmailOutboxProcessorUseCase } from '../../application/use-cases/notifications/email-outbox-processor.use-case.js';
import type { OrganizationStatus } from '../../domain/value-objects/enums.js';
import { CurrentUserContext } from '../../presentation/decorators/current-user.decorator.js';
import { PlatformAdminMfaGuard } from '../../presentation/guards/platform-admin-mfa.guard.js';
import { SupabaseJwtGuard } from '../../presentation/guards/supabase-jwt.guard.js';
import {
  AddAdminTeamMemberDto,
  AdjustSubscriptionDto,
  CreateAccountTemplateDto,
  CreateBusinessTypeDto,
  CreatePlanDto,
  OrgStatusReasonDto,
} from './admin.dto.js';

/**
 * Espace Admin — Module séparé avec guards dédiés (JWT + Rôle Admin + 2FA TOTP aal2 obligatoire).
 * Aucune route ne permet de lire une écriture, un inventaire, une facture, un client ou un produit,
 * ni de se connecter à la place d'un client.
 */
@ApiTags('admin')
@ApiBearerAuth('supabase-jwt')
@UseGuards(SupabaseJwtGuard, PlatformAdminMfaGuard)
@Controller('admin')
export class AdminController {
  constructor(
    private readonly adminUseCases: AdminUseCases,
    private readonly emailProcessor: EmailOutboxProcessorUseCase,
  ) {}

  @Get('health')
  @ApiOperation({
    summary:
      'Santé complète de l’API et de la base Supabase (latence DB, taille, connexions, utilisateurs en ligne, file email)',
  })
  getSystemHealth(@CurrentUserContext() ctx: UserRequestContext) {
    return this.adminUseCases.getSystemHealth(ctx);
  }

  @Get('sessions')
  @ApiOperation({
    summary:
      'Liste des utilisateurs connectés, statut en ligne, début de session, dernière activité et durée de connexion',
  })
  listActiveSessions(
    @CurrentUserContext() ctx: UserRequestContext,
    @Query('onlineWindowMinutes') windowRaw?: string,
    @Query('limit') limitRaw?: string,
  ) {
    return this.adminUseCases.listActiveSessions(
      ctx,
      windowRaw ? Number.parseInt(windowRaw, 10) : 15,
      limitRaw ? Number.parseInt(limitRaw, 10) : 100,
    );
  }

  @Get('dashboard')
  @ApiOperation({
    summary: 'Tableau de bord admin (statistiques globales agrégées uniquement)',
  })
  getDashboard(@CurrentUserContext() ctx: UserRequestContext) {
    return this.adminUseCases.getDashboardStats(ctx);
  }

  @Get('organizations')
  @ApiOperation({
    summary: 'Liste des entreprises avec volume d’écritures (nombre seulement)',
  })
  listOrganizations(
    @CurrentUserContext() ctx: UserRequestContext,
    @Query('limit') limitRaw?: string,
    @Query('offset') offsetRaw?: string,
    @Query('status') status?: OrganizationStatus,
    @Query('search') search?: string,
  ) {
    return this.adminUseCases.listOrganizations(ctx, {
      limit: limitRaw ? Number.parseInt(limitRaw, 10) : 50,
      offset: offsetRaw ? Number.parseInt(offsetRaw, 10) : 0,
      status,
      search,
    });
  }

  @Post('organizations/:orgId/suspend')
  @ApiOperation({
    summary: 'Suspendre une entreprise (motif obligatoire + email + audit_logs)',
  })
  suspendOrganization(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Body() dto: OrgStatusReasonDto,
  ) {
    return this.adminUseCases.suspendOrganization(ctx, orgId, dto.reason);
  }

  @Post('organizations/:orgId/reactivate')
  @ApiOperation({
    summary: 'Réactiver une entreprise (motif obligatoire + email + audit_logs)',
  })
  reactivateOrganization(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Body() dto: OrgStatusReasonDto,
  ) {
    return this.adminUseCases.reactivateOrganization(ctx, orgId, dto.reason);
  }

  @Patch('subscriptions/:subId')
  @ApiOperation({
    summary:
      'Corriger un abonnement, accorder un essai/mois offert ou constater un paiement manuel',
  })
  adjustSubscription(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('subId') subId: string,
    @Body() dto: AdjustSubscriptionDto,
  ) {
    return this.adminUseCases.adjustSubscription(ctx, subId, {
      status: dto.status,
      currentPeriodEnd: dto.currentPeriodEnd,
      recordManualPaymentXof: dto.recordManualPaymentXof,
      reason: dto.reason,
    });
  }

  @Get('plans')
  @ApiOperation({ summary: 'Lister les plans d’abonnement' })
  listPlans(@CurrentUserContext() ctx: UserRequestContext) {
    return this.adminUseCases.listPlans(ctx);
  }

  @Post('plans')
  @ApiOperation({ summary: 'Créer un plan d’abonnement' })
  createPlan(
    @CurrentUserContext() ctx: UserRequestContext,
    @Body() dto: CreatePlanDto,
  ) {
    return this.adminUseCases.createPlan(ctx, {
      code: dto.code,
      name: dto.name,
      description: dto.description,
      priceXof: dto.priceXof,
      billingPeriodDays: dto.billingPeriodDays,
      trialDays: dto.trialDays,
      gracePeriodDays: dto.gracePeriodDays,
    });
  }

  @Get('business-types')
  @ApiOperation({ summary: 'Lister les types de commerce' })
  listBusinessTypes(@CurrentUserContext() ctx: UserRequestContext) {
    return this.adminUseCases.listBusinessTypes(ctx);
  }

  @Post('business-types')
  @ApiOperation({ summary: 'Créer un type de commerce' })
  createBusinessType(
    @CurrentUserContext() ctx: UserRequestContext,
    @Body() dto: CreateBusinessTypeDto,
  ) {
    return this.adminUseCases.createBusinessType(ctx, {
      code: dto.code,
      name: dto.name,
      description: dto.description,
    });
  }

  @Get('account-templates')
  @ApiOperation({ summary: 'Lister les plans de comptes versionnés' })
  listAccountTemplates(
    @CurrentUserContext() ctx: UserRequestContext,
    @Query('businessTypeId') businessTypeId?: string,
    @Query('templateVersion') versionRaw?: string,
  ) {
    return this.adminUseCases.listAccountTemplates(
      ctx,
      businessTypeId,
      versionRaw ? Number.parseInt(versionRaw, 10) : undefined,
    );
  }

  @Post('account-templates')
  @ApiOperation({
    summary:
      'Ajouter une ligne dans une version de plan de comptes (ne modifie pas les entreprises existantes)',
  })
  createAccountTemplate(
    @CurrentUserContext() ctx: UserRequestContext,
    @Body() dto: CreateAccountTemplateDto,
  ) {
    return this.adminUseCases.createAccountTemplate(ctx, {
      businessTypeId: dto.businessTypeId,
      templateVersion: dto.templateVersion,
      smtCode: dto.smtCode,
      label: dto.label,
      nature: dto.nature,
    });
  }

  @Get('audit-logs')
  @ApiOperation({ summary: 'Consulter le journal d’audit de la plateforme' })
  listAuditLogs(
    @CurrentUserContext() ctx: UserRequestContext,
    @Query('limit') limitRaw?: string,
    @Query('action') action?: string,
  ) {
    return this.adminUseCases.listAuditLogs(
      ctx,
      limitRaw ? Number.parseInt(limitRaw, 10) : 100,
      action,
    );
  }

  @Get('team')
  @ApiOperation({ summary: 'Lister l’équipe administrateur' })
  listTeam(@CurrentUserContext() ctx: UserRequestContext) {
    return this.adminUseCases.listAdminTeam(ctx);
  }

  @Post('team')
  @ApiOperation({ summary: 'Ajouter un administrateur (2FA obligatoire à la connexion)' })
  addTeamMember(
    @CurrentUserContext() ctx: UserRequestContext,
    @Body() dto: AddAdminTeamMemberDto,
  ) {
    return this.adminUseCases.addAdminTeamMember(ctx, dto.userId, dto.role);
  }

  @Get('notifications/outbox')
  @ApiOperation({ summary: 'Superviser la file email_outbox' })
  listOutbox(
    @CurrentUserContext() ctx: UserRequestContext,
    @Query('limit') limitRaw?: string,
  ) {
    return this.adminUseCases.listEmailOutbox(
      ctx,
      limitRaw ? Number.parseInt(limitRaw, 10) : 50,
    );
  }

  @Post('notifications/outbox/process')
  @ApiOperation({ summary: 'Déclencher le traitement immédiat des emails dus' })
  processOutbox() {
    return this.emailProcessor.processDueBatch(25);
  }
}
