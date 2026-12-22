import { Module } from '@nestjs/common';
import {
  AUDIT_LOG_REPOSITORY_PORT,
  type AuditLogRepositoryPort,
} from '../../application/ports/audit-and-email.ports.js';
import {
  LEDGER_REPOSITORY_PORT,
  type LedgerRepositoryPort,
} from '../../application/ports/ledger.repository.js';
import { ClosingAndExportUseCases } from '../../application/use-cases/ledger/closing-and-export.use-cases.js';
import { LedgerUseCases } from '../../application/use-cases/ledger/ledger.use-cases.js';
import { SmtCalculationService } from '../../domain/services/smt-calculation.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { LedgerController } from './ledger.controller.js';

@Module({
  imports: [AuthModule],
  controllers: [LedgerController],
  providers: [
    SmtCalculationService,
    {
      provide: LedgerUseCases,
      useFactory: (
        ledgerRepo: LedgerRepositoryPort,
        smtCalc: SmtCalculationService,
        auditRepo: AuditLogRepositoryPort,
      ) => new LedgerUseCases(ledgerRepo, smtCalc, auditRepo),
      inject: [
        LEDGER_REPOSITORY_PORT,
        SmtCalculationService,
        AUDIT_LOG_REPOSITORY_PORT,
      ],
    },
    {
      provide: ClosingAndExportUseCases,
      useFactory: (
        ledgerRepo: LedgerRepositoryPort,
        smtCalc: SmtCalculationService,
        auditRepo: AuditLogRepositoryPort,
      ) => new ClosingAndExportUseCases(ledgerRepo, smtCalc, auditRepo),
      inject: [
        LEDGER_REPOSITORY_PORT,
        SmtCalculationService,
        AUDIT_LOG_REPOSITORY_PORT,
      ],
    },
  ],
  exports: [LedgerUseCases, ClosingAndExportUseCases, SmtCalculationService],
})
export class LedgerModule {}
