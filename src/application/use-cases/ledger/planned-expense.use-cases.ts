import { randomUUID } from 'node:crypto';
import { DomainError } from '../../../domain/common/domain-error.js';
import { MoneyXof } from '../../../domain/common/money-xof.js';
import { assertValidUuid } from '../../../domain/common/uuid.js';
import type { Transaction } from '../../../domain/entities/ledger.entities.js';
import {
  computeNextDueDate,
  PLANNED_EXPENSE_RECURRENCES,
  type PlannedExpense,
  type PlannedExpenseStatus,
} from '../../../domain/entities/planned-expense.entity.js';
import type { SmtAlert } from '../../../domain/services/smt-calculation.service.js';
import {
  type TreasuryForecastResult,
  TreasuryForecastService,
} from '../../../domain/services/treasury-forecast.service.js';
import type { AuditLogRepositoryPort } from '../../ports/audit-and-email.ports.js';
import type { LedgerRepositoryPort } from '../../ports/ledger.repository.js';
import type { UserRequestContext } from '../../ports/organization.repository.js';
import type {
  CreatePlannedExpenseInput,
  PlannedExpenseRepositoryPort,
  UpdatePlannedExpenseInput,
} from '../../ports/planned-expense.repository.js';
import type { SpendingLimitsRepositoryPort } from '../../ports/spending-limits.repository.js';
import { computeEffectiveSpendingLimits } from '../../../domain/entities/spending-limits.entity.js';
import type { LedgerUseCases } from './ledger.use-cases.js';

export type PlannedExpensePeriodFilter =
  | 'today'
  | 'week'
  | 'month'
  | 'overdue'
  | 'all';

export interface ConfirmPlannedExpenseInput {
  organizationId: string;
  plannedExpenseId: string;
  transactionId: string;
  actualAmountXof?: number;
  actualDate?: string;
  actualPaymentSupportId?: string;
  pieceNumber?: string | null;
  label?: string;
}

export interface ConfirmPlannedExpenseResult {
  plannedExpense: PlannedExpense;
  transaction: Transaction;
  alerts: SmtAlert[];
  varianceXof: number;
  nextOccurrence: PlannedExpense | null;
}

export class PlannedExpenseUseCases {
  constructor(
    private readonly repo: PlannedExpenseRepositoryPort,
    private readonly ledgerUseCases: LedgerUseCases,
    private readonly auditLogRepo: AuditLogRepositoryPort,
    private readonly forecastService: TreasuryForecastService = new TreasuryForecastService(),
    private readonly ledgerRepo?: LedgerRepositoryPort,
    private readonly spendingLimitsRepo?: SpendingLimitsRepositoryPort,
  ) {}

  async list(
    ctx: UserRequestContext,
    organizationId: string,
    params?: {
      fiscalYearId?: string;
      status?: PlannedExpenseStatus;
      period?: PlannedExpensePeriodFilter;
      fromDate?: string;
      toDate?: string;
    },
  ): Promise<PlannedExpense[]> {
    const validOrgId = assertValidUuid(organizationId, 'organizationId');
    let fromDate = params?.fromDate;
    let toDate = params?.toDate;
    let status = params?.status;

    const today = new Date().toISOString().slice(0, 10);
    const addDays = (days: number) => {
      const [y, m, d] = today.split('-').map((n) => Number.parseInt(n, 10));
      return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
    };

    if (params?.period && params.period !== 'all') {
      if (params.period === 'today') {
        fromDate = today;
        toDate = today;
      } else if (params.period === 'week') {
        fromDate = today;
        toDate = addDays(7);
      } else if (params.period === 'month') {
        fromDate = today;
        toDate = addDays(30);
      } else if (params.period === 'overdue') {
        toDate = addDays(-1);
        status = status ?? 'planned';
      }
    }

    return this.repo.list(ctx, validOrgId, {
      fiscalYearId: params?.fiscalYearId
        ? assertValidUuid(params.fiscalYearId, 'fiscalYearId')
        : undefined,
      status,
      fromDate,
      toDate,
    });
  }

  async create(
    ctx: UserRequestContext,
    input: CreatePlannedExpenseInput,
  ): Promise<PlannedExpense> {
    const id = assertValidUuid(input.id, 'id');
    const organizationId = assertValidUuid(
      input.organizationId,
      'organizationId',
    );
    const fiscalYearId = assertValidUuid(input.fiscalYearId, 'fiscalYearId');
    const accountId = assertValidUuid(input.accountId, 'accountId');
    const paymentSupportId = assertValidUuid(
      input.paymentSupportId,
      'paymentSupportId',
    );
    MoneyXof.positive(input.plannedAmountXof);

    if (!PLANNED_EXPENSE_RECURRENCES.includes(input.recurrence)) {
      throw new DomainError('VALIDATION_ERROR', 'Récurrence invalide.');
    }

    const label = input.label.trim();
    if (label.length < 2) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Le libellé de la dépense prévisionnelle est trop court.',
      );
    }

    return this.repo.create(ctx, {
      ...input,
      id,
      organizationId,
      fiscalYearId,
      accountId,
      paymentSupportId,
      supplierId: input.supplierId
        ? assertValidUuid(input.supplierId, 'supplierId')
        : null,
      label,
    });
  }

  async update(
    ctx: UserRequestContext,
    organizationId: string,
    id: string,
    patch: UpdatePlannedExpenseInput,
  ): Promise<PlannedExpense> {
    const validOrgId = assertValidUuid(organizationId, 'organizationId');
    const validId = assertValidUuid(id, 'id');

    const existing = await this.repo.findById(ctx, validOrgId, validId);
    if (!existing) {
      throw new DomainError(
        'NOT_FOUND',
        'Dépense prévisionnelle introuvable.',
      );
    }
    if (existing.status !== 'planned') {
      throw new DomainError(
        'CONFLICT',
        'Seule une dépense en statut "planned" peut être modifiée.',
      );
    }
    if (patch.plannedAmountXof !== undefined) {
      MoneyXof.positive(patch.plannedAmountXof);
    }

    return this.repo.update(ctx, validOrgId, validId, patch);
  }

  async cancel(
    ctx: UserRequestContext,
    organizationId: string,
    id: string,
  ): Promise<PlannedExpense> {
    const validOrgId = assertValidUuid(organizationId, 'organizationId');
    const validId = assertValidUuid(id, 'id');

    const existing = await this.repo.findById(ctx, validOrgId, validId);
    if (!existing) {
      throw new DomainError(
        'NOT_FOUND',
        'Dépense prévisionnelle introuvable.',
      );
    }
    if (existing.status !== 'planned') {
      throw new DomainError(
        'CONFLICT',
        'Impossible d’annuler une dépense déjà confirmée ou annulée.',
      );
    }

    return this.repo.markCancelled(ctx, validOrgId, validId);
  }

  /**
   * Confirme que la dépense prévue a été réellement payée :
   * 1) Enregistre la vraie écriture dans `transactions` (applique refus de caisse négative SMT)
   * 2) Lie `transaction_id` et passe la prévision en `confirmed`
   * 3) Si récurrente (daily, weekly, monthly, quarterly, yearly), génère la prochaine échéance !
   */
  async confirm(
    ctx: UserRequestContext,
    input: ConfirmPlannedExpenseInput,
  ): Promise<ConfirmPlannedExpenseResult> {
    const validOrgId = assertValidUuid(input.organizationId, 'organizationId');
    const validPlannedId = assertValidUuid(
      input.plannedExpenseId,
      'plannedExpenseId',
    );
    const validTxId = assertValidUuid(input.transactionId, 'transactionId');

    const planned = await this.repo.findById(ctx, validOrgId, validPlannedId);
    if (!planned) {
      throw new DomainError(
        'NOT_FOUND',
        'Dépense prévisionnelle introuvable.',
      );
    }
    if (planned.status !== 'planned') {
      throw new DomainError(
        'CONFLICT',
        'Cette dépense prévisionnelle a déjà été confirmée ou annulée.',
      );
    }

    const actualAmountXof = input.actualAmountXof ?? planned.plannedAmountXof;
    MoneyXof.positive(actualAmountXof);

    const actualSupportId = input.actualPaymentSupportId
      ? assertValidUuid(input.actualPaymentSupportId, 'actualPaymentSupportId')
      : planned.paymentSupportId;
    const actualDate = input.actualDate ?? new Date().toISOString().slice(0, 10);

    // 1. Crée la vraie écriture de dépense (vérifie exercice ouvert + caisse négative)
    const { transaction, alerts } = await this.ledgerUseCases.recordTransaction(
      ctx,
      {
        id: validTxId,
        organizationId: validOrgId,
        fiscalYearId: planned.fiscalYearId,
        entryDate: actualDate,
        pieceNumber: input.pieceNumber ?? null,
        label: input.label?.trim() || planned.label,
        paymentSupportId: actualSupportId,
        direction: 'out',
        accountId: planned.accountId,
        amountXof: actualAmountXof,
        supplierId: planned.supplierId,
      },
    );

    // 2. Marque la prévision comme confirmée et liée à l'écriture
    const confirmed = await this.repo.markConfirmed(
      ctx,
      validOrgId,
      validPlannedId,
      {
        actualAmountXof,
        transactionId: transaction.id,
        confirmedAt: new Date().toISOString(),
        confirmedBy: ctx.userId,
      },
    );

    // 3. Si récurrente, planifie automatiquement l'échéance suivante
    let nextOccurrence: PlannedExpense | null = null;
    const nextDueDate = computeNextDueDate(planned.dueDate, planned.recurrence);
    if (
      nextDueDate &&
      (!planned.recurrenceEndDate || nextDueDate <= planned.recurrenceEndDate)
    ) {
      nextOccurrence = await this.repo.create(ctx, {
        id: randomUUID(),
        organizationId: validOrgId,
        fiscalYearId: planned.fiscalYearId,
        dueDate: nextDueDate,
        label: planned.label,
        accountId: planned.accountId,
        paymentSupportId: planned.paymentSupportId,
        supplierId: planned.supplierId,
        plannedAmountXof: planned.plannedAmountXof,
        recurrence: planned.recurrence,
        recurrenceEndDate: planned.recurrenceEndDate,
        parentPlannedExpenseId: planned.parentPlannedExpenseId ?? planned.id,
        notes: planned.notes,
      });
    }

    const varianceXof = actualAmountXof - planned.plannedAmountXof;
    const allAlerts: SmtAlert[] = [...alerts];
    if (varianceXof > 0) {
      const overrunPct =
        Math.round((varianceXof / planned.plannedAmountXof) * 1000) / 10;
      allAlerts.push({
        code: 'PLANNED_BUDGET_EXCEEDED',
        severity: 'warning',
        message: `Dépassement de budget : ${actualAmountXof} XOF dépensés pour ${planned.plannedAmountXof} XOF prévus (+${varianceXof} XOF, +${overrunPct}%).`,
        details: {
          plannedAmountXof: planned.plannedAmountXof,
          actualAmountXof,
          overrunXof: varianceXof,
          overrunPct,
        },
      });
    }

    await this.auditLogRepo.record(ctx, {
      actorId: ctx.userId,
      actorRole: 'member',
      organizationId: validOrgId,
      action: 'planned_expense.confirmed',
      resourceType: 'planned_expense',
      resourceId: confirmed.id,
      metadata: {
        transactionId: transaction.id,
        plannedAmountXof: planned.plannedAmountXof,
        actualAmountXof,
        varianceXof,
        nextOccurrenceId: nextOccurrence?.id ?? null,
      },
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    return {
      plannedExpense: confirmed,
      transaction,
      alerts: allAlerts,
      varianceXof,
      nextOccurrence,
    };
  }

  /**
   * Calcule la trésorerie projetée ("vrai disponible") = trésorerie réelle SMT − dépenses prévues
   * + contrôle de dépassement Jour / Semaine / Mois (shouldBlinkAlert).
   */
  async getForecast(
    ctx: UserRequestContext,
    organizationId: string,
    fiscalYearId: string,
    horizonDays = 30,
  ): Promise<TreasuryForecastResult> {
    const validOrgId = assertValidUuid(organizationId, 'organizationId');
    const validFyId = assertValidUuid(fiscalYearId, 'fiscalYearId');

    const [summary, plannedExpenses, transactions, rawLimits] = await Promise.all([
      this.ledgerUseCases.getFiscalYearSummary(ctx, validOrgId, validFyId),
      this.repo.list(ctx, validOrgId, { fiscalYearId: validFyId }),
      this.ledgerRepo
        ? this.ledgerRepo.listTransactionsForCalculation(
            ctx,
            validOrgId,
            validFyId,
          )
        : Promise.resolve([]),
      this.spendingLimitsRepo
        ? this.spendingLimitsRepo
            .findByOrganizationId(ctx, validOrgId)
            .catch(() => null)
        : Promise.resolve(null),
    ]);

    const spendingLimits = rawLimits
      ? computeEffectiveSpendingLimits(rawLimits)
      : null;

    return this.forecastService.calculate({
      currentTreasuryXof: summary.closingTreasuryXof,
      plannedExpenses,
      transactions,
      spendingLimits,
      horizonDays,
    });
  }
}
