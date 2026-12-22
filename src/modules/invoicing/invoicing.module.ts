import { Module } from '@nestjs/common';
import {
  EMAIL_OUTBOX_REPOSITORY_PORT,
  type EmailOutboxRepositoryPort,
} from '../../application/ports/audit-and-email.ports.js';
import {
  CERTIFICATION_FACTURE_PORT,
  type CertificationFacturePort,
} from '../../application/ports/fne-certification.port.js';
import {
  INVOICING_REPOSITORY_PORT,
  type InvoicingRepositoryPort,
} from '../../application/ports/invoicing.repository.js';
import { InvoicingUseCases } from '../../application/use-cases/invoicing/invoicing.use-cases.js';
import { FneSimulatorAdapter } from '../../infrastructure/fne/fne-simulator.adapter.js';
import { AuthModule } from '../auth/auth.module.js';
import { InvoicingController } from './invoicing.controller.js';

@Module({
  imports: [AuthModule],
  controllers: [InvoicingController],
  providers: [
    { provide: CERTIFICATION_FACTURE_PORT, useClass: FneSimulatorAdapter },
    {
      provide: InvoicingUseCases,
      useFactory: (
        repo: InvoicingRepositoryPort,
        fnePort: CertificationFacturePort,
        emailOutbox: EmailOutboxRepositoryPort,
      ) => new InvoicingUseCases(repo, fnePort, emailOutbox),
      inject: [
        INVOICING_REPOSITORY_PORT,
        CERTIFICATION_FACTURE_PORT,
        EMAIL_OUTBOX_REPOSITORY_PORT,
      ],
    },
  ],
  exports: [InvoicingUseCases, CERTIFICATION_FACTURE_PORT],
})
export class InvoicingModule {}
