import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { UserRequestContext } from '../../application/ports/organization.repository.js';
import { SubscriptionUseCases } from '../../application/use-cases/subscriptions/subscription.use-cases.js';
import { CurrentUserContext } from '../../presentation/decorators/current-user.decorator.js';
import { OrgRoles } from '../../presentation/decorators/org-roles.decorator.js';
import { OrganizationRoleGuard } from '../../presentation/guards/organization-role.guard.js';
import { SupabaseJwtGuard } from '../../presentation/guards/supabase-jwt.guard.js';
import { CreateCheckoutDto, PaymentWebhookDto } from './subscriptions.dto.js';

@ApiTags('subscriptions')
@Controller()
export class SubscriptionsController {
  constructor(private readonly subUseCases: SubscriptionUseCases) {}

  @Get('plans')
  @UseGuards(SupabaseJwtGuard)
  @ApiBearerAuth('supabase-jwt')
  @ApiOperation({ summary: 'Lister les offres d’abonnement actives' })
  listPlans(@CurrentUserContext() ctx: UserRequestContext) {
    return this.subUseCases.listPlans(ctx);
  }

  @Get('organizations/:orgId/subscription')
  @UseGuards(SupabaseJwtGuard)
  @ApiBearerAuth('supabase-jwt')
  @ApiOperation({
    summary:
      'État courant de l’abonnement (essai, actif, en retard, expiré, suspendu + délai de grâce hors connexion 7j)',
  })
  getSubscription(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
  ) {
    return this.subUseCases.getOrganizationSubscription(ctx, orgId);
  }

  @Post('organizations/:orgId/subscription/checkout')
  @UseGuards(SupabaseJwtGuard, OrganizationRoleGuard)
  @OrgRoles('owner')
  @ApiBearerAuth('supabase-jwt')
  @ApiOperation({
    summary: 'Générer un lien de paiement mensuel manuel auprès de l’agrégateur — owner uniquement',
  })
  createCheckout(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Body() dto: CreateCheckoutDto,
  ) {
    return this.subUseCases.initiateMonthlyCheckout(ctx, orgId, dto.returnUrl);
  }

  @Get('organizations/:orgId/payments')
  @UseGuards(SupabaseJwtGuard, OrganizationRoleGuard)
  @OrgRoles('owner', 'accountant')
  @ApiBearerAuth('supabase-jwt')
  @ApiOperation({ summary: 'Historique des paiements d’abonnement de l’entreprise — owner/accountant' })
  listPayments(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
  ) {
    return this.subUseCases.listPayments(ctx, orgId);
  }

  @Post('webhooks/payments/:provider')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Webhook agrégateur de paiement : vérification signature HMAC, traitement idempotent et recoupement retour',
  })
  @ApiHeader({
    name: 'x-payment-signature',
    required: true,
    description: 'Signature HMAC-SHA256 du corps JSON',
  })
  handleWebhook(
    @Headers('x-payment-signature') signature: string | undefined,
    @Body() dto: PaymentWebhookDto,
  ) {
    const rawBody = JSON.stringify(dto);
    return this.subUseCases.handlePaymentWebhook(rawBody, signature ?? '', dto);
  }
}
