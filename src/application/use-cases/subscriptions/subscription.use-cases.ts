import { DomainError } from '../../../domain/common/domain-error.js';
import { assertValidUuid } from '../../../domain/common/uuid.js';
import {
  isSubscriptionWritable,
  type Payment,
  type Plan,
  type Subscription,
} from '../../../domain/entities/subscription.entities.js';
import type {
  AuditLogRepositoryPort,
  EmailOutboxRepositoryPort,
} from '../../ports/audit-and-email.ports.js';
import type { UserRequestContext } from '../../ports/organization.repository.js';
import type {
  CreateCheckoutResponse,
  PaymentGatewayPort,
} from '../../ports/payment-and-email.ports.js';
import type { SubscriptionRepositoryPort } from '../../ports/subscription.repository.js';

export interface SubscriptionStatusView {
  subscription: Subscription | null;
  canWrite: boolean;
  canReadAndExport: boolean;
  offlineGraceDays: number;
}

export interface PaymentWebhookPayload {
  providerTransactionId: string;
  organizationId: string;
  subscriptionId: string;
  amountXof: number;
  status: 'succeeded' | 'failed' | 'pending';
  paymentMethod?: string | null;
}

export interface WebhookProcessingResult {
  alreadyProcessed: boolean;
  paymentId: string;
  paymentStatus: Payment['status'];
  subscriptionStatus?: Subscription['status'];
}

export class SubscriptionUseCases {
  constructor(
    private readonly subRepo: SubscriptionRepositoryPort,
    private readonly paymentGateway: PaymentGatewayPort,
    private readonly emailOutboxRepo: EmailOutboxRepositoryPort,
    private readonly auditLogRepo: AuditLogRepositoryPort,
  ) {}

  listPlans(ctx: UserRequestContext): Promise<Plan[]> {
    return this.subRepo.listActivePlans(ctx);
  }

  async getOrganizationSubscription(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<SubscriptionStatusView> {
    const validOrgId = assertValidUuid(organizationId, 'organizationId');
    const subscription = await this.subRepo.findCurrentSubscription(
      ctx,
      validOrgId,
    );

    if (!subscription) {
      return {
        subscription: null,
        canWrite: true,
        canReadAndExport: true,
        offlineGraceDays: 7,
      };
    }

    return {
      subscription,
      canWrite: isSubscriptionWritable(subscription.status),
      canReadAndExport: true,
      offlineGraceDays: subscription.offlineGraceDays,
    };
  }

  listPayments(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<Payment[]> {
    return this.subRepo.listPaymentsForOrg(
      ctx,
      assertValidUuid(organizationId, 'organizationId'),
    );
  }

  async initiateMonthlyCheckout(
    ctx: UserRequestContext,
    organizationId: string,
    returnUrl: string,
  ): Promise<CreateCheckoutResponse> {
    const validOrgId = assertValidUuid(organizationId, 'organizationId');
    const sub = await this.subRepo.findCurrentSubscription(ctx, validOrgId);
    if (!sub) {
      throw new DomainError(
        'NOT_FOUND',
        'Aucun abonnement trouvé pour cette entreprise.',
      );
    }

    const plan = await this.subRepo.findPlanById(sub.planId);
    if (!plan) {
      throw new DomainError('NOT_FOUND', 'Plan d’abonnement introuvable.');
    }

    const checkout = await this.paymentGateway.createCheckout({
      organizationId: validOrgId,
      subscriptionId: sub.id,
      amountXof: plan.priceXof,
      customerEmail: ctx.email ?? 'client@smt.ci',
      returnUrl,
      description: `Abonnement mensuel ${plan.name}`,
    });

    await this.subRepo.upsertPaymentFromProvider({
      organizationId: validOrgId,
      subscriptionId: sub.id,
      provider: checkout.provider,
      providerTransactionId: checkout.providerTransactionId,
      amountXof: plan.priceXof,
      status: 'pending',
    });

    return checkout;
  }

  /**
   * Traitement idempotent du webhook de l'agrégateur :
   * 1) Vérification signature HMAC
   * 2) Idempotence stricte via providerTransactionId
   * 3) Appel de vérification retour auprès de l'agrégateur
   * 4) Activation / renouvellement abonnement + email paiement_recu + audit_logs
   */
  async handlePaymentWebhook(
    rawBody: string,
    signatureHeader: string,
    payload: PaymentWebhookPayload,
  ): Promise<WebhookProcessingResult> {
    const validSignature = this.paymentGateway.verifyWebhookSignature(
      rawBody,
      signatureHeader,
    );
    if (!validSignature) {
      throw new DomainError(
        'UNAUTHORIZED',
        'Signature webhook agrégateur invalide.',
      );
    }

    // 1. Idempotence : si déjà traité avec succès, ignorer sans créer de doublon
    const existing = await this.subRepo.findPaymentByProviderTxId(
      payload.providerTransactionId,
    );
    if (existing && existing.status === 'succeeded') {
      return {
        alreadyProcessed: true,
        paymentId: existing.id,
        paymentStatus: existing.status,
      };
    }

    // 2. Recoupement auprès de l'agrégateur
    const verified = await this.paymentGateway.verifyTransaction(
      payload.providerTransactionId,
    );

    const payment = await this.subRepo.upsertPaymentFromProvider({
      organizationId: assertValidUuid(payload.organizationId, 'organizationId'),
      subscriptionId: assertValidUuid(payload.subscriptionId, 'subscriptionId'),
      provider: this.paymentGateway.providerName,
      providerTransactionId: payload.providerTransactionId,
      amountXof: verified.amountXof || payload.amountXof,
      status: verified.status,
      paymentMethod: verified.paymentMethod ?? payload.paymentMethod ?? null,
      paidAt: verified.paidAt,
      verifiedAt: new Date().toISOString(),
      rawWebhookPayload: verified.rawResponse,
    });

    if (verified.status !== 'succeeded') {
      return {
        alreadyProcessed: false,
        paymentId: payment.id,
        paymentStatus: payment.status,
      };
    }

    // 3. Activer / prolonger l'abonnement
    const sub = await this.subRepo.findSubscriptionByIdService(
      payload.subscriptionId,
    );
    if (!sub) {
      throw new DomainError('NOT_FOUND', 'Abonnement introuvable.');
    }
    const plan = await this.subRepo.findPlanById(sub.planId);
    const periodDays = plan?.billingPeriodDays ?? 30;

    const baseDate =
      new Date(sub.currentPeriodEnd).getTime() > Date.now()
        ? new Date(sub.currentPeriodEnd)
        : new Date();
    const nextPeriodEnd = new Date(
      baseDate.getTime() + periodDays * 86_400_000,
    ).toISOString();

    const updatedSub = await this.subRepo.updateSubscriptionStatusService(
      sub.id,
      'active',
      nextPeriodEnd,
      null,
    );

    // 4. Email paiement_recu via email_outbox
    const ownerEmail = await this.subRepo.findOwnerEmailForOrg(
      sub.organizationId,
    );
    if (ownerEmail) {
      await this.emailOutboxRepo.enqueue({
        organizationId: sub.organizationId,
        toEmail: ownerEmail,
        templateKey: 'paiement_recu',
        payload: {
          amountXof: payment.amountXof,
          providerTransactionId: payment.providerTransactionId,
          nextPeriodEnd,
        },
      });
    }

    await this.auditLogRepo.record(null, {
      actorId: '00000000-0000-0000-0000-000000000000',
      actorRole: 'system_webhook',
      organizationId: sub.organizationId,
      action: 'subscription.payment_succeeded',
      resourceType: 'payment',
      resourceId: payment.id,
      metadata: {
        provider: this.paymentGateway.providerName,
        providerTransactionId: payment.providerTransactionId,
        amountXof: payment.amountXof,
        nextPeriodEnd,
      },
    });

    return {
      alreadyProcessed: false,
      paymentId: payment.id,
      paymentStatus: payment.status,
      subscriptionStatus: updatedSub.status,
    };
  }

  /**
   * Réconciliation quotidienne des paiements en attente auprès de l'agrégateur.
   */
  async reconcilePendingPayments(): Promise<{ checked: number; updated: number }> {
    const pending = await this.subRepo.listPendingPayments();
    let updated = 0;

    for (const p of pending) {
      const verified = await this.paymentGateway.verifyTransaction(
        p.providerTransactionId,
      );
      if (verified.status !== p.status) {
        await this.subRepo.upsertPaymentFromProvider({
          organizationId: p.organizationId,
          subscriptionId: p.subscriptionId,
          provider: p.provider,
          providerTransactionId: p.providerTransactionId,
          amountXof: verified.amountXof || p.amountXof,
          status: verified.status,
          paymentMethod: verified.paymentMethod,
          paidAt: verified.paidAt,
          verifiedAt: new Date().toISOString(),
          rawWebhookPayload: verified.rawResponse,
        });
        updated += 1;
      }
    }

    return { checked: pending.length, updated };
  }
}
