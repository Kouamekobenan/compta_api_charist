import { describe, expect, it, vi } from 'vitest';
import type { AuditLogRepositoryPort } from '../../../src/application/ports/audit-and-email.ports.js';
import type { UserRequestContext } from '../../../src/application/ports/organization.repository.js';
import type {
  SpendingLimitsRepositoryPort,
  UpsertSpendingLimitsData,
} from '../../../src/application/ports/spending-limits.repository.js';
import { SpendingLimitsUseCases } from '../../../src/application/use-cases/ledger/spending-limits.use-cases.js';
import {
  computeEffectiveSpendingLimits,
  type OrganizationSpendingLimits,
} from '../../../src/domain/entities/spending-limits.entity.js';
import { TreasuryForecastService } from '../../../src/domain/services/treasury-forecast.service.js';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const SUP_ID = '44444444-4444-4444-8444-444444444444';
const CTX: UserRequestContext = {
  userId: '22222222-2222-4222-8222-222222222222',
  accessToken: 'jwt',
  email: 'owner@entreprise.ci',
};

describe('SpendingLimitsUseCases & Forecast Integration', () => {
  it('retourne des valeurs null/0 sans 404 quand aucun plafond n’existe encore, puis calcule semaine (×7) et mois (×nbJours) automatiquement depuis dailyLimitXof', async () => {
    let stored: OrganizationSpendingLimits | null = null;

    const repo: SpendingLimitsRepositoryPort = {
      findByOrganizationId: vi.fn().mockImplementation(async () => stored),
      upsert: vi
        .fn()
        .mockImplementation(
          async (_ctx: UserRequestContext, data: UpsertSpendingLimitsData) => {
            stored = {
              ...data,
              updatedBy: CTX.userId,
              updatedAt: '2026-12-29T10:00:00Z',
            };
            return stored;
          },
        ),
    };

    const auditRepo: AuditLogRepositoryPort = {
      record: vi.fn().mockResolvedValue(undefined),
    };
    const useCases = new SpendingLimitsUseCases(repo, auditRepo);

    // 1. GET avant création -> pas de 404, valeurs null/0
    const initial = await useCases.get(CTX, ORG_ID, '2026-12-29');
    expect(initial.dailyLimitXof).toBeNull();
    expect(initial.effectiveDailyLimitXof).toBe(0);
    expect(initial.effectiveWeeklyLimitXof).toBe(0);
    expect(initial.effectiveMonthlyLimitXof).toBe(0);

    // 2. PUT avec dailyLimitXof = 5 000, autoComputeFromDaily = true (décembre = 31 jours)
    const updated = await useCases.upsert(
      CTX,
      ORG_ID,
      {
        dailyLimitXof: 5_000,
        weeklyLimitXof: null,
        monthlyLimitXof: null,
        autoComputeFromDaily: true,
      },
      '2026-12-29',
    );

    expect(updated.dailyLimitXof).toBe(5_000);
    expect(updated.effectiveDailyLimitXof).toBe(5_000);
    expect(updated.effectiveWeeklyLimitXof).toBe(35_000); // 5 000 * 7
    expect(updated.effectiveMonthlyLimitXof).toBe(155_000); // 5 000 * 31
  });

  it('un plafond journalier défini hier ne génère AUCUN overdueCount, ne réduit PAS projectedAvailableXof, et déclenche shouldBlinkAlert uniquement en cas de dépassement réel', () => {
    const limits = computeEffectiveSpendingLimits(
      {
        organizationId: ORG_ID,
        dailyLimitXof: 5_000,
        weeklyLimitXof: null,
        monthlyLimitXof: null,
        autoComputeFromDaily: true,
        updatedBy: CTX.userId,
        updatedAt: '2026-12-28T09:00:00Z', // défini hier !
      },
      '2026-12-29',
    );

    const forecastService = new TreasuryForecastService();

    // Cas 1 : 3 000 FCFA dépensés aujourd'hui (< 5 000) -> AUCUN retard, AUCUNE alerte, disponible intact
    const underLimit = forecastService.calculate({
      currentTreasuryXof: 500_000,
      plannedExpenses: [],
      spendingLimits: limits,
      referenceDateIso: '2026-12-29',
      transactions: [
        {
          id: 'tx-1',
          entryDate: '2026-12-29',
          paymentSupportId: SUP_ID,
          direction: 'out',
          amountXof: 3_000,
          accountNature: 'expense',
          smtCode: '60',
        },
      ],
    });

    expect(underLimit.overdueCount).toBe(0);
    expect(underLimit.overduePlannedXof).toBe(0);
    expect(underLimit.committedWithinHorizonXof).toBe(0);
    expect(underLimit.projectedAvailableXof).toBe(500_000);
    expect(underLimit.spendingControl.today.plannedBudgetXof).toBe(5_000);
    expect(underLimit.spendingControl.today.actualSpentXof).toBe(3_000);
    expect(underLimit.spendingControl.today.isExceeded).toBe(false);
    expect(underLimit.spendingControl.week.plannedBudgetXof).toBe(35_000);
    expect(underLimit.spendingControl.month.plannedBudgetXof).toBe(155_000);
    expect(underLimit.spendingControl.shouldBlinkAlert).toBe(false);

    // Cas 2 : 6 500 FCFA dépensés aujourd'hui (> 5 000) -> shouldBlinkAlert passe à true, toujours 0 overdueCount !
    const overLimit = forecastService.calculate({
      currentTreasuryXof: 500_000,
      plannedExpenses: [],
      spendingLimits: limits,
      referenceDateIso: '2026-12-29',
      transactions: [
        {
          id: 'tx-2',
          entryDate: '2026-12-29',
          paymentSupportId: SUP_ID,
          direction: 'out',
          amountXof: 6_500,
          accountNature: 'expense',
          smtCode: '60',
        },
      ],
    });

    expect(overLimit.overdueCount).toBe(0);
    expect(overLimit.projectedAvailableXof).toBe(500_000);
    expect(overLimit.spendingControl.today.isExceeded).toBe(true);
    expect(overLimit.spendingControl.today.overrunXof).toBe(1_500);
    expect(overLimit.spendingControl.shouldBlinkAlert).toBe(true);
  });
});
