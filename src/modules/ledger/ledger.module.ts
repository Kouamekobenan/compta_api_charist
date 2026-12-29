import { Module } from '@nestjs/common';
import {
  AUDIT_LOG_REPOSITORY_PORT,
  type AuditLogRepositoryPort,
} from '../../application/ports/audit-and-email.ports.js';
import {
  LEDGER_REPOSITORY_PORT,
  type LedgerRepositoryPort,
} from '../../application/ports/ledger.repository.js';
import {
  PLANNED_EXPENSE_REPOSITORY_PORT,
  type PlannedExpenseRepositoryPort,
} from '../../application/ports/planned-expense.repository.js';
import {
  SPENDING_LIMITS_REPOSITORY_PORT,
  type SpendingLimitsRepositoryPort,
} from '../../application/ports/spending-limits.repository.js';
import { ClosingAndExportUseCases } from '../../application/use-cases/ledger/closing-and-export.use-cases.js';
import { LedgerUseCases } from '../../application/use-cases/ledger/ledger.use-cases.js';
import { PlannedExpenseUseCases } from '../../application/use-cases/ledger/planned-expense.use-cases.js';
import { SpendingLimitsUseCases } from '../../application/use-cases/ledger/spending-limits.use-cases.js';
import { SmtCalculationService } from '../../domain/services/smt-calculation.service.js';
import { SmtMonthlySummaryService } from '../../domain/services/smt-monthly-summary.service.js';
import { TreasuryForecastService } from '../../domain/services/treasury-forecast.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { LedgerController } from './ledger.controller.js';
import { PlannedExpensesController } from './planned-expenses.controller.js';
import { SpendingLimitsController } from './spending-limits.controller.js';

@Module({
  imports: [AuthModule],
  controllers: [
    LedgerController,
    PlannedExpensesController,
    SpendingLimitsController,
  ],
  providers: [
    SmtCalculationService,
    SmtMonthlySummaryService,
    TreasuryForecastService,
    {
      provide: LedgerUseCases,
      useFactory: (
        ledgerRepo: LedgerRepositoryPort,
        smtCalc: SmtCalculationService,
        auditRepo: AuditLogRepositoryPort,
        smtMonthly: SmtMonthlySummaryService,
      ) => new LedgerUseCases(ledgerRepo, smtCalc, auditRepo, smtMonthly),
      inject: [
        LEDGER_REPOSITORY_PORT,
        SmtCalculationService,
        AUDIT_LOG_REPOSITORY_PORT,
        SmtMonthlySummaryService,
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
    {
      provide: PlannedExpenseUseCases,
      useFactory: (
        repo: PlannedExpenseRepositoryPort,
        ledgerUseCases: LedgerUseCases,
        auditRepo: AuditLogRepositoryPort,
        forecastService: TreasuryForecastService,
        ledgerRepo: LedgerRepositoryPort,
        spendingLimitsRepo: SpendingLimitsRepositoryPort,
      ) =>
        new PlannedExpenseUseCases(
          repo,
          ledgerUseCases,
          auditRepo,
          forecastService,
          ledgerRepo,
          spendingLimitsRepo,
        ),
      inject: [
        PLANNED_EXPENSE_REPOSITORY_PORT,
        LedgerUseCases,
        AUDIT_LOG_REPOSITORY_PORT,
        TreasuryForecastService,
        LEDGER_REPOSITORY_PORT,
        SPENDING_LIMITS_REPOSITORY_PORT,
      ],
    },
    {
      provide: SpendingLimitsUseCases,
      useFactory: (
        repo: SpendingLimitsRepositoryPort,
        auditRepo: AuditLogRepositoryPort,
      ) => new SpendingLimitsUseCases(repo, auditRepo),
      inject: [SPENDING_LIMITS_REPOSITORY_PORT, AUDIT_LOG_REPOSITORY_PORT],
    },
  ],
  exports: [
    LedgerUseCases,
    ClosingAndExportUseCases,
    PlannedExpenseUseCases,
    SpendingLimitsUseCases,
    SmtCalculationService,
  ],
})
export class LedgerModule {}
