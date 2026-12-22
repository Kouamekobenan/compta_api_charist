import { describe, expect, it, vi } from 'vitest';
import type {
  AuditLogRepositoryPort,
  EmailOutboxRepositoryPort,
} from '../../../src/application/ports/audit-and-email.ports.js';
import type { EmailSenderPort } from '../../../src/application/ports/payment-and-email.ports.js';
import type {
  CreatePaymentRecordInput,
  EmailOutboxRecord,
  EmailOutboxWorkerRepositoryPort,
  SubscriptionRepositoryPort,
} from '../../../src/application/ports/subscription.repository.js';
import { EmailOutboxProcessorUseCase } from '../../../src/application/use-cases/notifications/email-outbox-processor.use-case.js';
import {
  type PaymentWebhookPayload,
  SubscriptionUseCases,
} from '../../../src/application/use-cases/subscriptions/subscription.use-cases.js';
import {
  isSubscriptionWritable,
  type Payment,
  type Subscription,
} from '../../../src/domain/entities/subscription.entities.js';
import { PaymentSimulatorAdapter } from '../../../src/infrastructure/payments/payment-simulator.adapter.js';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const SUB_ID = '22222222-2222-4222-8222-222222222222';
const PLAN_ID = '33333333-3333-4333-8333-333333333333';

describe('SubscriptionUseCases — Webhooks idempotents & états d’abonnement', () => {
  it('enregistre un seul paiement lorsque le même webhook est reçu deux fois', async () => {
    const payments = new Map<string, Payment>();
    const gateway = new PaymentSimulatorAdapter();

    const sub: Subscription = {
      id: SUB_ID,
      organizationId: ORG_ID,
      planId: PLAN_ID,
      status: 'past_due',
      startsAt: '2026-11-01T00:00:00Z',
      currentPeriodEnd: '2026-12-01T00:00:00Z',
      graceUntil: '2026-12-08T00:00:00Z',
      offlineGraceDays: 7,
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-01T00:00:00Z',
      version: 1,
      deletedAt: null,
    };

    const emailEnqueueMock = vi.fn().mockResolvedValue(undefined);
    const auditRecordMock = vi.fn().mockResolvedValue(undefined);

    const subRepo = {
      findPaymentByProviderTxId: vi
        .fn()
        .mockImplementation(async (txId: string) => payments.get(txId) ?? null),
      upsertPaymentFromProvider: vi
        .fn()
        .mockImplementation(async (input: CreatePaymentRecordInput) => {
          const rec: Payment = {
            id: payments.get(input.providerTransactionId)?.id ?? crypto.randomUUID(),
            organizationId: input.organizationId,
            subscriptionId: input.subscriptionId,
            provider: input.provider,
            providerTransactionId: input.providerTransactionId,
            amountXof: input.amountXof,
            currency: 'XOF',
            status: input.status,
            paymentMethod: input.paymentMethod ?? null,
            paidAt: input.paidAt ?? null,
            verifiedAt: input.verifiedAt ?? null,
            rawWebhookPayload: input.rawWebhookPayload ?? null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          payments.set(input.providerTransactionId, rec);
          return rec;
        }),
      findSubscriptionByIdService: vi.fn().mockResolvedValue(sub),
      findPlanById: vi.fn().mockResolvedValue({
        id: PLAN_ID,
        code: 'SMT_STANDARD',
        name: 'SMT Standard',
        description: null,
        priceXof: 5_000,
        billingPeriodDays: 30,
        trialDays: 14,
        gracePeriodDays: 7,
        isActive: true,
      }),
      updateSubscriptionStatusService: vi
        .fn()
        .mockImplementation(async (_id: string, status: Subscription['status']) => ({
          ...sub,
          status,
        })),
      findOwnerEmailForOrg: vi.fn().mockResolvedValue('owner@entreprise.ci'),
    } as unknown as SubscriptionRepositoryPort;

    const emailOutbox: EmailOutboxRepositoryPort = { enqueue: emailEnqueueMock };
    const auditRepo: AuditLogRepositoryPort = { record: auditRecordMock };

    const useCases = new SubscriptionUseCases(
      subRepo,
      gateway,
      emailOutbox,
      auditRepo,
    );

    const payload: PaymentWebhookPayload = {
      providerTransactionId: 'SIM-PAY-UNIQUE-001',
      organizationId: ORG_ID,
      subscriptionId: SUB_ID,
      amountXof: 5_000,
      status: 'succeeded',
      paymentMethod: 'orange_money',
    };
    const rawBody = JSON.stringify(payload);
    const signature = gateway.computeSignature(rawBody);

    // 1er appel : traité normalement
    const first = await useCases.handlePaymentWebhook(rawBody, signature, payload);
    expect(first.alreadyProcessed).toBe(false);
    expect(first.paymentStatus).toBe('succeeded');
    expect(first.subscriptionStatus).toBe('active');
    expect(payments.size).toBe(1);
    expect(emailEnqueueMock).toHaveBeenCalledOnce();

    // 2e appel identique : ignoré de façon idempotente
    const second = await useCases.handlePaymentWebhook(rawBody, signature, payload);
    expect(second.alreadyProcessed).toBe(true);
    expect(payments.size).toBe(1);
    expect(emailEnqueueMock).toHaveBeenCalledOnce();
  });

  it('refuse un webhook dont la signature HMAC est invalide', async () => {
    const gateway = new PaymentSimulatorAdapter();
    const useCases = new SubscriptionUseCases(
      {} as SubscriptionRepositoryPort,
      gateway,
      { enqueue: vi.fn() },
      { record: vi.fn() },
    );

    const payload: PaymentWebhookPayload = {
      providerTransactionId: 'SIM-PAY-BAD-SIG',
      organizationId: ORG_ID,
      subscriptionId: SUB_ID,
      amountXof: 5_000,
      status: 'succeeded',
    };

    await expect(
      useCases.handlePaymentWebhook(JSON.stringify(payload), 'bad-sig', payload),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('passe les abonnements expirés et suspendus en lecture et export uniquement', () => {
    expect(isSubscriptionWritable('trial')).toBe(true);
    expect(isSubscriptionWritable('active')).toBe(true);
    expect(isSubscriptionWritable('past_due')).toBe(true);
    expect(isSubscriptionWritable('expired')).toBe(false);
    expect(isSubscriptionWritable('suspended')).toBe(false);
  });
});

describe('EmailOutboxProcessorUseCase — File email avec reprise automatique', () => {
  it('envoie les emails en attente et planifie une reprise exponentielle en cas d’échec', async () => {
    const due: EmailOutboxRecord[] = [
      {
        id: 'mail-1',
        organizationId: ORG_ID,
        toEmail: 'ok@entreprise.ci',
        templateKey: 'bienvenue',
        payload: { fullName: 'Kouamé' },
        status: 'pending',
        attempts: 0,
        maxAttempts: 5,
        nextRetryAt: new Date().toISOString(),
        lastError: null,
        sentAt: null,
      },
      {
        id: 'mail-2',
        organizationId: ORG_ID,
        toEmail: 'fail@entreprise.ci',
        templateKey: 'rappel_echeance',
        payload: { dueDate: '2026-12-31' },
        status: 'pending',
        attempts: 1,
        maxAttempts: 5,
        nextRetryAt: new Date().toISOString(),
        lastError: null,
        sentAt: null,
      },
    ];

    const markSentMock = vi.fn().mockResolvedValue(undefined);
    const markFailedMock = vi.fn().mockResolvedValue(undefined);

    const outboxRepo: EmailOutboxWorkerRepositoryPort = {
      fetchDueEmails: vi.fn().mockResolvedValue(due),
      markSent: markSentMock,
      markFailedWithRetry: markFailedMock,
    };

    const sender: EmailSenderPort = {
      send: vi.fn().mockImplementation(async (req: { to: string }) => {
        if (req.to.startsWith('fail')) {
          throw new Error('SMTP timeout');
        }
        return { messageId: 'msg-1' };
      }),
    };

    const processor = new EmailOutboxProcessorUseCase(outboxRepo, sender);
    const summary = await processor.processDueBatch(10);

    expect(summary).toEqual({ processed: 2, sent: 1, failed: 1 });
    expect(markSentMock).toHaveBeenCalledWith('mail-1');
    expect(markFailedMock).toHaveBeenCalledWith(
      'mail-2',
      2,
      expect.any(String),
      'SMTP timeout',
    );
  });
});
