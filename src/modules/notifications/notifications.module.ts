import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  EMAIL_SENDER_PORT,
  type EmailSenderPort,
} from '../../application/ports/payment-and-email.ports.js';
import {
  EMAIL_OUTBOX_WORKER_REPOSITORY_PORT,
  type EmailOutboxWorkerRepositoryPort,
} from '../../application/ports/subscription.repository.js';
import { EmailOutboxProcessorUseCase } from '../../application/use-cases/notifications/email-outbox-processor.use-case.js';
import type { AppEnvConfig } from '../../infrastructure/config/env.config.js';
import { EmailSimulatorAdapter } from '../../infrastructure/email/email-simulator.adapter.js';
import { SmtpEmailAdapter } from '../../infrastructure/email/smtp-email.adapter.js';

@Module({
  providers: [
    EmailSimulatorAdapter,
    {
      provide: EMAIL_SENDER_PORT,
      useFactory: (
        config: ConfigService<AppEnvConfig>,
        simulator: EmailSimulatorAdapter,
      ): EmailSenderPort => {
        const provider = config.get('EMAIL_PROVIDER', { infer: true });
        const host = config.get('MAIL_HOST', { infer: true });
        const user = config.get('MAIL_USER', { infer: true });
        const pass = config.get('MAIL_PASS', { infer: true });

        if (
          (provider === 'smtp' || provider === 'brevo') &&
          host &&
          user &&
          pass
        ) {
          return new SmtpEmailAdapter(config);
        }
        // Active automatiquement SMTP dès que MAIL_HOST + MAIL_USER + MAIL_PASS sont définis hors test
        if (
          config.get('NODE_ENV', { infer: true }) !== 'test' &&
          host &&
          user &&
          pass
        ) {
          return new SmtpEmailAdapter(config);
        }
        return simulator;
      },
      inject: [ConfigService, EmailSimulatorAdapter],
    },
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
