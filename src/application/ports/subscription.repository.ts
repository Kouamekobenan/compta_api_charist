import type {
  Payment,
  Plan,
  Subscription,
} from '../../domain/entities/subscription.entities.js';
import type { SubscriptionStatus } from '../../domain/value-objects/enums.js';
import type { EmailTemplateKey } from './audit-and-email.ports.js';
import type { UserRequestContext } from './organization.repository.js';

export interface CreatePaymentRecordInput {
  organizationId: string;
  subscriptionId: string;
  provider: string;
  providerTransactionId: string;
  amountXof: number;
  status: Payment['status'];
  paymentMethod?: string | null;
  paidAt?: string | null;
  verifiedAt?: string | null;
  rawWebhookPayload?: Record<string, unknown> | null;
}

export interface SubscriptionRepositoryPort {
  listActivePlans(ctx: UserRequestContext): Promise<Plan[]>;
  findPlanById(planId: string): Promise<Plan | null>;
  findCurrentSubscription(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<Subscription | null>;
  findSubscriptionByIdService(
    subscriptionId: string,
  ): Promise<Subscription | null>;
  listPaymentsForOrg(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<Payment[]>;

  // Opérations webhooks & cron (service role)
  findPaymentByProviderTxId(
    providerTransactionId: string,
  ): Promise<Payment | null>;
  listPendingPayments(): Promise<Payment[]>;
  upsertPaymentFromProvider(input: CreatePaymentRecordInput): Promise<Payment>;
  updateSubscriptionStatusService(
    subscriptionId: string,
    status: SubscriptionStatus,
    currentPeriodEnd?: string,
    graceUntil?: string | null,
  ): Promise<Subscription>;
  findOwnerEmailForOrg(organizationId: string): Promise<string | null>;
}

export const SUBSCRIPTION_REPOSITORY_PORT = Symbol(
  'SUBSCRIPTION_REPOSITORY_PORT',
);

export interface EmailOutboxRecord {
  id: string;
  organizationId: string | null;
  toEmail: string;
  templateKey: EmailTemplateKey;
  payload: Record<string, unknown>;
  status: 'pending' | 'processing' | 'sent' | 'failed';
  attempts: number;
  maxAttempts: number;
  nextRetryAt: string;
  lastError: string | null;
  sentAt: string | null;
}

export interface EmailOutboxWorkerRepositoryPort {
  fetchDueEmails(limit: number): Promise<EmailOutboxRecord[]>;
  markSent(id: string): Promise<void>;
  markFailedWithRetry(
    id: string,
    attempts: number,
    nextRetryAt: string,
    lastError: string,
  ): Promise<void>;
}

export const EMAIL_OUTBOX_WORKER_REPOSITORY_PORT = Symbol(
  'EMAIL_OUTBOX_WORKER_REPOSITORY_PORT',
);
