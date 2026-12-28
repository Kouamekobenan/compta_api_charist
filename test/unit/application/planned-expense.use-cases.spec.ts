import { describe, expect, it, vi } from 'vitest';
import type { AuditLogRepositoryPort } from '../../../src/application/ports/audit-and-email.ports.js';
import type { UserRequestContext } from '../../../src/application/ports/organization.repository.js';
import type {
  CreatePlannedExpenseInput,
  PlannedExpenseRepositoryPort,
} from '../../../src/application/ports/planned-expense.repository.js';
import type { LedgerUseCases } from '../../../src/application/use-cases/ledger/ledger.use-cases.js';
import { PlannedExpenseUseCases } from '../../../src/application/use-cases/ledger/planned-expense.use-cases.js';
import {
  computeNextDueDate,
  type PlannedExpense,
} from '../../../src/domain/entities/planned-expense.entity.js';
import { TreasuryForecastService } from '../../../src/domain/services/treasury-forecast.service.js';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const FY_ID = '22222222-2222-4222-8222-222222222222';
const ACC_ID = '33333333-3333-4333-8333-333333333333';
const SUP_ID = '44444444-4444-4444-8444-444444444444';
const PLANNED_ID = '55555555-5555-4555-8555-555555555555';
const TX_ID = '66666666-6666-4666-8666-666666666666';

const CTX: UserRequestContext = {
  userId: '77777777-7777-4777-8777-777777777777',
  accessToken: 'jwt',
  email: 'owner@entreprise.ci',
};

function makePlanned(overrides?: Partial<PlannedExpense>): PlannedExpense {
  return {
    id: PLANNED_ID,
    organizationId: ORG_ID,
    fiscalYearId: FY_ID,
    dueDate: '2026-12-28',
    label: 'Achat carburant livraison',
    accountId: ACC_ID,
    paymentSupportId: SUP_ID,
    supplierId: null,
    plannedAmountXof: 50_000,
    actualAmountXof: null,
    status: 'planned',
    recurrence: 'weekly',
    recurrenceEndDate: null,
    parentPlannedExpenseId: null,
    transactionId: null,
    confirmedAt: null,
    confirmedBy: null,
    notes: null,
    createdBy: CTX.userId,
    createdAt: '2026-12-28T09:00:00Z',
    updatedAt: '2026-12-28T09:00:00Z',
    version: 1,
    deletedAt: null,
    ...overrides,
  };
}

describe('PlannedExpenseUseCases & TreasuryForecastService', () => {
  it('calcule correctement les prochaines échéances daily, weekly, monthly, quarterly, yearly', () => {
    expect(computeNextDueDate('2026-12-28', 'daily')).toBe('2026-12-29');
    expect(computeNextDueDate('2026-12-28', 'weekly')).toBe('2027-01-04');
    expect(computeNextDueDate('2026-12-15', 'monthly')).toBe('2027-01-15');
    expect(computeNextDueDate('2026-01-10', 'quarterly')).toBe('2026-04-10');
    expect(computeNextDueDate('2026-05-01', 'yearly')).toBe('2027-05-01');
    expect(computeNextDueDate('2026-12-28', 'none')).toBeNull();
  });

  it('crée la vraie écriture dans transactions à la confirmation, calcule l’écart prévu/réel et génère l’échéance suivante (weekly)', async () => {
    const initial = makePlanned({
      dueDate: '2026-12-28',
      plannedAmountXof: 50_000,
      recurrence: 'weekly',
    });

    const createdNext: CreatePlannedExpenseInput[] = [];
    const repo = {
      findById: vi.fn().mockResolvedValue(initial),
      markConfirmed: vi
        .fn()
        .mockImplementation(
          async (
            _ctx: UserRequestContext,
            _orgId: string,
            _id: string,
            params: { actualAmountXof: number; transactionId: string },
          ) => ({
            ...initial,
            status: 'confirmed' as const,
            actualAmountXof: params.actualAmountXof,
            transactionId: params.transactionId,
          }),
        ),
      create: vi
        .fn()
        .mockImplementation(
          async (_ctx: UserRequestContext, input: CreatePlannedExpenseInput) => {
            createdNext.push(input);
            return makePlanned({
              id: input.id,
              dueDate: input.dueDate,
              parentPlannedExpenseId: input.parentPlannedExpenseId ?? null,
            });
          },
        ),
    } as unknown as PlannedExpenseRepositoryPort;

    const recordTransactionMock = vi.fn().mockResolvedValue({
      transaction: {
        id: TX_ID,
        organizationId: ORG_ID,
        fiscalYearId: FY_ID,
        entryDate: '2026-12-28',
        label: initial.label,
        paymentSupportId: SUP_ID,
        direction: 'out',
        accountId: ACC_ID,
        amountXof: 47_500,
        status: 'validated',
      },
      alerts: [],
    });

    const ledgerUseCases = {
      recordTransaction: recordTransactionMock,
    } as unknown as LedgerUseCases;

    const auditRecordMock = vi.fn().mockResolvedValue(undefined);
    const useCases = new PlannedExpenseUseCases(
      repo,
      ledgerUseCases,
      { record: auditRecordMock } satisfies AuditLogRepositoryPort,
    );

    const res = await useCases.confirm(CTX, {
      organizationId: ORG_ID,
      plannedExpenseId: PLANNED_ID,
      transactionId: TX_ID,
      actualAmountXof: 47_500,
      actualDate: '2026-12-28',
    });

    expect(recordTransactionMock).toHaveBeenCalledOnce();
    expect(res.plannedExpense.status).toBe('confirmed');
    expect(res.plannedExpense.transactionId).toBe(TX_ID);
    expect(res.varianceXof).toBe(-2_500); // Économie de 2 500 XOF vs prévu
    expect(res.nextOccurrence).not.toBeNull();
    expect(createdNext[0].dueDate).toBe('2027-01-04'); // +7 jours !
    expect(auditRecordMock).toHaveBeenCalledWith(
      CTX,
      expect.objectContaining({ action: 'planned_expense.confirmed' }),
    );
  });

  it('calcule la trésorerie projetée ("vrai disponible"), les retards, les échéances du jour/7j et détecte une tension de trésorerie', () => {
    const forecast = new TreasuryForecastService().calculate({
      currentTreasuryXof: 200_000,
      referenceDateIso: '2026-12-28',
      horizonDays: 30,
      plannedExpenses: [
        // En retard (hier) : 30 000
        makePlanned({ id: 'p1', dueDate: '2026-12-27', plannedAmountXof: 30_000 }),
        // Aujourd'hui : 50 000
        makePlanned({ id: 'p2', dueDate: '2026-12-28', plannedAmountXof: 50_000 }),
        // Dans 5 jours : 150 000
        makePlanned({ id: 'p3', dueDate: '2027-01-02', plannedAmountXof: 150_000 }),
        // Hors horizon (dans 45 jours) : 100 000 (ne compte pas dans l'horizon 30j)
        makePlanned({ id: 'p4', dueDate: '2027-02-11', plannedAmountXof: 100_000 }),
        // Déjà confirmée (suivi budgétaire : prévu 40k, payé 45k -> +5k dépassement)
        makePlanned({
          id: 'p5',
          dueDate: '2026-12-20',
          plannedAmountXof: 40_000,
          actualAmountXof: 45_000,
          status: 'confirmed',
        }),
      ],
    });

    expect(forecast.overduePlannedXof).toBe(30_000);
    expect(forecast.overdueCount).toBe(1);
    expect(forecast.dueTodayXof).toBe(50_000);
    expect(forecast.dueNext7DaysXof).toBe(200_000); // 50k + 150k
    expect(forecast.committedWithinHorizonXof).toBe(230_000); // 30k + 50k + 150k
    expect(forecast.projectedAvailableXof).toBe(-30_000); // 200k - 230k
    expect(forecast.hasTreasuryTension).toBe(true);
    expect(forecast.tensionShortfallXof).toBe(30_000);
    expect(forecast.budgetTracking.varianceXof).toBe(5_000);
  });

  it('déclenche l’alerte clignotante (shouldBlinkAlert) si une dépense de 5 000 prévue aujourd’hui est dépassée (ex: 6 500 dépensés)', () => {
    const forecast = new TreasuryForecastService().calculate({
      currentTreasuryXof: 500_000,
      referenceDateIso: '2026-12-28',
      horizonDays: 30,
      plannedExpenses: [
        makePlanned({
          id: 'day-budget',
          dueDate: '2026-12-28',
          plannedAmountXof: 5_000,
          status: 'confirmed',
          actualAmountXof: 6_500,
        }),
      ],
      transactions: [
        {
          id: 'tx-today-1',
          entryDate: '2026-12-28',
          paymentSupportId: SUP_ID,
          direction: 'out',
          amountXof: 6_500,
          accountNature: 'expense',
          smtCode: '60',
        },
      ],
    });

    expect(forecast.spendingControl.today.plannedBudgetXof).toBe(5_000);
    expect(forecast.spendingControl.today.actualSpentXof).toBe(6_500);
    expect(forecast.spendingControl.today.overrunXof).toBe(1_500);
    expect(forecast.spendingControl.today.usagePct).toBe(130);
    expect(forecast.spendingControl.today.isExceeded).toBe(true);
    expect(forecast.spendingControl.shouldBlinkAlert).toBe(true);
    expect(forecast.spendingControl.alertMessages[0]).toMatch(
      /Dépassement journalier/i,
    );
  });

  it('ne déclenche PAS de fausse alerte (shouldBlinkAlert: false) avec 150 000 FCFA dépensés hier et une dépense journalière de 5 000 FCFA créée aujourd’hui', () => {
    const forecast = new TreasuryForecastService().calculate({
      currentTreasuryXof: 500_000,
      referenceDateIso: '2026-12-28', // Lundi -> 4 jours restants en décembre (28, 29, 30, 31) et 7 jours dans la semaine
      horizonDays: 30,
      plannedExpenses: [
        makePlanned({
          id: 'daily-5k',
          dueDate: '2026-12-28',
          plannedAmountXof: 5_000,
          recurrence: 'daily',
          status: 'planned',
        }),
      ],
      transactions: [
        {
          id: 'tx-yesterday',
          entryDate: '2026-12-27',
          paymentSupportId: SUP_ID,
          direction: 'out',
          amountXof: 150_000,
          accountNature: 'expense',
          smtCode: '60',
        },
      ],
    });

    expect(forecast.spendingControl.today.plannedBudgetXof).toBe(5_000);
    expect(forecast.spendingControl.today.actualSpentXof).toBe(0);
    expect(forecast.spendingControl.today.isExceeded).toBe(false);

    // Projection daily sur la semaine (7 jours : 28 déc -> 3 jan) = 35 000
    expect(forecast.spendingControl.week.plannedBudgetXof).toBe(35_000);
    expect(forecast.spendingControl.week.actualSpentXof).toBe(0);
    expect(forecast.spendingControl.week.isExceeded).toBe(false);

    // Projection daily sur le mois (28, 29, 30, 31 déc = 4 jours) = 20 000 ; les 150 000 d'hier ne sont pas comptés !
    expect(forecast.spendingControl.month.plannedBudgetXof).toBe(20_000);
    expect(forecast.spendingControl.month.actualSpentXof).toBe(0);
    expect(forecast.spendingControl.month.isExceeded).toBe(false);

    expect(forecast.spendingControl.shouldBlinkAlert).toBe(false);
    expect(forecast.spendingControl.alertMessages).toHaveLength(0);
  });
});
