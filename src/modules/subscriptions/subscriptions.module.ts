import { Module } from '@nestjs/common';
import {
  AUDIT_LOG_REPOSITORY_PORT,
  type AuditLogRepositoryPort,
  EMAIL_OUTBOX_REPOSITORY_PORT,
  type EmailOutboxRepositoryPort,
} from '../../application/ports/audit-and-email.ports.js';
import {
  PAYMENT_GATEWAY_PORT,
  type PaymentGatewayPort,
} from '../../application/ports/payment-and-email.ports.js';
import {
  SUBSCRIPTION_REPOSITORY_PORT,
  type SubscriptionRepositoryPort,
} from '../../application/ports/subscription.repository.js';
import { SubscriptionUseCases } from '../../application/use-cases/subscriptions/subscription.use-cases.js';
import { PaymentSimulatorAdapter } from '../../infrastructure/payments/payment-simulator.adapter.js';
import { AuthModule } from '../auth/auth.module.js';
import { SubscriptionsController } from './subscriptions.controller.js';

@Module({
  imports: [AuthModule],
  controllers: [SubscriptionsController],
  providers: [
    { provide: PAYMENT_GATEWAY_PORT, useClass: PaymentSimulatorAdapter },
    {
      provide: SubscriptionUseCases,
      useFactory: (
        subRepo: SubscriptionRepositoryPort,
        gateway: PaymentGatewayPort,
        emailOutbox: EmailOutboxRepositoryPort,
        auditRepo: AuditLogRepositoryPort,
      ) =>
        new SubscriptionUseCases(subRepo, gateway, emailOutbox, auditRepo),
      inject: [
        SUBSCRIPTION_REPOSITORY_PORT,
        PAYMENT_GATEWAY_PORT,
        EMAIL_OUTBOX_REPOSITORY_PORT,
        AUDIT_LOG_REPOSITORY_PORT,
      ],
    },
  ],
  exports: [SubscriptionUseCases, PAYMENT_GATEWAY_PORT],
})
export class SubscriptionsModule {}
