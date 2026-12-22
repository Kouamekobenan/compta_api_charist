import { Injectable } from '@nestjs/common';
import type { UserRequestContext } from '../../../application/ports/organization.repository.js';
import type {
  CreatePaymentRecordInput,
  EmailOutboxRecord,
  EmailOutboxWorkerRepositoryPort,
  SubscriptionRepositoryPort,
} from '../../../application/ports/subscription.repository.js';
import { DomainError } from '../../../domain/common/domain-error.js';
import type {
  Payment,
  Plan,
  Subscription,
} from '../../../domain/entities/subscription.entities.js';
import type { SubscriptionStatus } from '../../../domain/value-objects/enums.js';
import {
  SupabaseServiceClient,
  SupabaseUserClientFactory,
} from '../supabase-clients.js';

interface PlanRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  price_xof: number;
  billing_period_days: number;
  trial_days: number;
  grace_period_days: number;
  is_active: boolean;
}

interface SubscriptionRow {
  id: string;
  organization_id: string;
  plan_id: string;
  status: SubscriptionStatus;
  starts_at: string;
  current_period_end: string;
  grace_until: string | null;
  offline_grace_days: number;
  created_at: string;
  updated_at: string;
  version: number;
  deleted_at: string | null;
}

interface PaymentRow {
  id: string;
  organization_id: string;
  subscription_id: string;
  provider: string;
  provider_transaction_id: string;
  amount_xof: number;
  currency: 'XOF';
  status: Payment['status'];
  payment_method: string | null;
  paid_at: string | null;
  verified_at: string | null;
  raw_webhook_payload: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

interface OutboxRow {
  id: string;
  organization_id: string | null;
  to_email: string;
  template_key: EmailOutboxRecord['templateKey'];
  payload: Record<string, unknown>;
  status: EmailOutboxRecord['status'];
  attempts: number;
  max_attempts: number;
  next_retry_at: string;
  last_error: string | null;
  sent_at: string | null;
}

@Injectable()
export class SupabaseSubscriptionRepository
  implements SubscriptionRepositoryPort
{
  constructor(
    private readonly userClientFactory: SupabaseUserClientFactory,
    private readonly serviceClient: SupabaseServiceClient,
  ) {}

  async listActivePlans(ctx: UserRequestContext): Promise<Plan[]> {
    const client = this.userClientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('plans')
      .select('*')
      .eq('is_active', true)
      .order('price_xof', { ascending: true })
      .returns<PlanRow[]>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return (data ?? []).map((r) => this.mapPlan(r));
  }

  async findPlanById(planId: string): Promise<Plan | null> {
    const client = this.serviceClient.getClient();
    const { data, error } = await client
      .from('plans')
      .select('*')
      .eq('id', planId)
      .maybeSingle<PlanRow>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return data ? this.mapPlan(data) : null;
  }

  async findCurrentSubscription(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<Subscription | null> {
    const client = this.userClientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('subscriptions')
      .select('*')
      .eq('organization_id', organizationId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle<SubscriptionRow>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return data ? this.mapSub(data) : null;
  }

  async findSubscriptionByIdService(
    subscriptionId: string,
  ): Promise<Subscription | null> {
    const client = this.serviceClient.getClient();
    const { data, error } = await client
      .from('subscriptions')
      .select('*')
      .eq('id', subscriptionId)
      .maybeSingle<SubscriptionRow>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return data ? this.mapSub(data) : null;
  }

  async listPaymentsForOrg(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<Payment[]> {
    const client = this.userClientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('payments')
      .select('*')
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: false })
      .returns<PaymentRow[]>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return (data ?? []).map((r) => this.mapPayment(r));
  }

  async findPaymentByProviderTxId(
    providerTransactionId: string,
  ): Promise<Payment | null> {
    const client = this.serviceClient.getClient();
    const { data, error } = await client
      .from('payments')
      .select('*')
      .eq('provider_transaction_id', providerTransactionId)
      .maybeSingle<PaymentRow>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return data ? this.mapPayment(data) : null;
  }

  async listPendingPayments(): Promise<Payment[]> {
    const client = this.serviceClient.getClient();
    const { data, error } = await client
      .from('payments')
      .select('*')
      .eq('status', 'pending')
      .returns<PaymentRow[]>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return (data ?? []).map((r) => this.mapPayment(r));
  }

  async upsertPaymentFromProvider(
    input: CreatePaymentRecordInput,
  ): Promise<Payment> {
    const client = this.serviceClient.getClient();
    const { data, error } = await client
      .from('payments')
      .upsert(
        {
          organization_id: input.organizationId,
          subscription_id: input.subscriptionId,
          provider: input.provider,
          provider_transaction_id: input.providerTransactionId,
          amount_xof: input.amountXof,
          status: input.status,
          payment_method: input.paymentMethod ?? null,
          paid_at: input.paidAt ?? null,
          verified_at: input.verifiedAt ?? null,
          raw_webhook_payload: input.rawWebhookPayload ?? null,
        },
        { onConflict: 'provider_transaction_id' },
      )
      .select('*')
      .single<PaymentRow>();
    if (error || !data) {
      throw new DomainError(
        'EXTERNAL_SERVICE_ERROR',
        error?.message ?? 'Échec enregistrement paiement.',
      );
    }
    return this.mapPayment(data);
  }

  async updateSubscriptionStatusService(
    subscriptionId: string,
    status: SubscriptionStatus,
    currentPeriodEnd?: string,
    graceUntil?: string | null,
  ): Promise<Subscription> {
    const client = this.serviceClient.getClient();
    const patch: Record<string, unknown> = { status };
    if (currentPeriodEnd !== undefined) {
      patch['current_period_end'] = currentPeriodEnd;
    }
    if (graceUntil !== undefined) {
      patch['grace_until'] = graceUntil;
    }

    const { data, error } = await client
      .from('subscriptions')
      .update(patch)
      .eq('id', subscriptionId)
      .select('*')
      .single<SubscriptionRow>();
    if (error || !data) {
      throw new DomainError(
        'EXTERNAL_SERVICE_ERROR',
        error?.message ?? 'Échec mise à jour abonnement.',
      );
    }
    return this.mapSub(data);
  }

  async findOwnerEmailForOrg(organizationId: string): Promise<string | null> {
    const client = this.serviceClient.getClient();
    const { data: membership } = await client
      .from('memberships')
      .select('user_id')
      .eq('organization_id', organizationId)
      .eq('role', 'owner')
      .is('deleted_at', null)
      .limit(1)
      .maybeSingle<{ user_id: string }>();

    if (!membership) return null;

    const { data: profile } = await client
      .from('profiles')
      .select('email')
      .eq('id', membership.user_id)
      .maybeSingle<{ email: string | null }>();

    return profile?.email ?? null;
  }

  private mapPlan(r: PlanRow): Plan {
    return {
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      priceXof: Number(r.price_xof),
      billingPeriodDays: r.billing_period_days,
      trialDays: r.trial_days,
      gracePeriodDays: r.grace_period_days,
      isActive: r.is_active,
    };
  }

  private mapSub(r: SubscriptionRow): Subscription {
    return {
      id: r.id,
      organizationId: r.organization_id,
      planId: r.plan_id,
      status: r.status,
      startsAt: r.starts_at,
      currentPeriodEnd: r.current_period_end,
      graceUntil: r.grace_until,
      offlineGraceDays: r.offline_grace_days,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      version: r.version,
      deletedAt: r.deleted_at,
    };
  }

  private mapPayment(r: PaymentRow): Payment {
    return {
      id: r.id,
      organizationId: r.organization_id,
      subscriptionId: r.subscription_id,
      provider: r.provider,
      providerTransactionId: r.provider_transaction_id,
      amountXof: Number(r.amount_xof),
      currency: r.currency,
      status: r.status,
      paymentMethod: r.payment_method,
      paidAt: r.paid_at,
      verifiedAt: r.verified_at,
      rawWebhookPayload: r.raw_webhook_payload,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }
}

@Injectable()
export class SupabaseEmailOutboxWorkerRepository
  implements EmailOutboxWorkerRepositoryPort
{
  constructor(private readonly serviceClient: SupabaseServiceClient) {}

  async fetchDueEmails(limit: number): Promise<EmailOutboxRecord[]> {
    const client = this.serviceClient.getClient();
    const { data, error } = await client
      .from('email_outbox')
      .select('*')
      .in('status', ['pending', 'failed'])
      .lte('next_retry_at', new Date().toISOString())
      .order('next_retry_at', { ascending: true })
      .limit(limit)
      .returns<OutboxRow[]>();

    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);

    return (data ?? [])
      .filter((r) => r.attempts < r.max_attempts)
      .map((r) => ({
        id: r.id,
        organizationId: r.organization_id,
        toEmail: r.to_email,
        templateKey: r.template_key,
        payload: r.payload ?? {},
        status: r.status,
        attempts: r.attempts,
        maxAttempts: r.max_attempts,
        nextRetryAt: r.next_retry_at,
        lastError: r.last_error,
        sentAt: r.sent_at,
      }));
  }

  async markSent(id: string): Promise<void> {
    const client = this.serviceClient.getClient();
    await client
      .from('email_outbox')
      .update({
        status: 'sent',
        sent_at: new Date().toISOString(),
        last_error: null,
      })
      .eq('id', id);
  }

  async markFailedWithRetry(
    id: string,
    attempts: number,
    nextRetryAt: string,
    lastError: string,
  ): Promise<void> {
    const client = this.serviceClient.getClient();
    await client
      .from('email_outbox')
      .update({
        status: 'failed',
        attempts,
        next_retry_at: nextRetryAt,
        last_error: lastError,
      })
      .eq('id', id);
  }
}
