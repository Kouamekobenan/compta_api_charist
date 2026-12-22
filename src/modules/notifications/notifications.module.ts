import { Module } from '@nestjs/common';
import {
  EMAIL_SENDER_PORT,
  type EmailSenderPort,
} from '../../application/ports/payment-and-email.ports.js';
import {
  EMAIL_OUTBOX_WORKER_REPOSITORY_PORT,
  type EmailOutboxWorkerRepositoryPort,
} from '../../application/ports/subscription.repository.js';
import { EmailOutboxProcessorUseCase } from '../../application/use-cases/notifications/email-outbox-processor.use-case.js';
import { EmailSimulatorAdapter } from '../../infrastructure/email/email-simulator.adapter.js';

@Module({
  providers: [
    { provide: EMAIL_SENDER_PORT, useClass: EmailSimulatorAdapter },
    {
      provide: EmailOutboxProcessorUseCase,
      useFactory: (
        outboxRepo: EmailOutboxWorkerRepositoryPort,
        sender: EmailSenderPort,
      ) => new EmailOutboxProcessorUseCase(outboxRepo, sender),
      inject: [EMAIL_OUTBOX_WORKER_REPOSITORY_PORT, EMAIL_SENDER_PORT],
    },
  ],
  exports: [EmailOutboxProcessorUseCase, EMAIL_SENDER_PORT],
})
export class NotificationsModule {}
