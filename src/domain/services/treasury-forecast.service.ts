import type { LedgerTransactionForCalc } from '../entities/ledger.entities.js';
import {
  computeNextDueDate,
  type PlannedExpense,
} from '../entities/planned-expense.entity.js';
import type { EffectiveSpendingLimits } from '../entities/spending-limits.entity.js';

export interface PeriodSpendingControl {
  plannedBudgetXof: number;
  actualSpentXof: number;
  remainingXof: number;
  overrunXof: number;
  usagePct: number | null;
  isExceeded: boolean;
}

export interface TreasuryForecastInput {
  currentTreasuryXof: number;
  plannedExpenses: PlannedExpense[];
  /** Écritures réelles de l'exercice pour comparer Dépensé réel vs Plafond/Prévu (jour/semaine/mois) */
  transactions?: LedgerTransactionForCalc[];
  /** Plafonds de dépenses (organization_spending_limits) prioritaires pour spendingControl */
  spendingLimits?: EffectiveSpendingLimits | null;
  referenceDateIso?: string; // YYYY-MM-DD, défaut = aujourd'hui UTC
  horizonDays?: number; // défaut = 30 jours
}

export interface TreasuryForecastResult {
  referenceDate: string;
  horizonDays: number;
  /** Trésorerie réelle actuelle (issue uniquement des transactions confirmées) */
  currentTreasuryXof: number;
  /** Dépenses prévues en retard (due_date < aujourd'hui) */
  overduePlannedXof: number;
  overdueCount: number;
  /** Dépenses prévues pour aujourd'hui */
  dueTodayXof: number;
  dueTodayCount: number;
  /** Dépenses prévues sur les 7 prochains jours (incluant aujourd'hui) */
  dueNext7DaysXof: number;
  dueNext7DaysCount: number;
  /** Total des engagements prévus (en retard + jusqu'à horizonDays) */
  committedWithinHorizonXof: number;
  /** Vrai solde disponible = trésorerie réelle − engagements prévus dans l'horizon */
  projectedAvailableXof: number;
  /** Alerte de tension si le disponible projeté devient négatif */
  hasTreasuryTension: boolean;
  tensionShortfallXof: number;
  /** Contrôle des plafonds de dépenses (Jour / Semaine / Mois) */
  spendingControl: {
    today: PeriodSpendingControl;
    week: PeriodSpendingControl;
    month: PeriodSpendingControl;
    /** true si un budget (jour, semaine ou mois) est dépassé ou tension trésorerie -> déclenche le clignotement UI */
    shouldBlinkAlert: boolean;
    alertMessages: string[];
  };
  /** Suivi budgétaire Prévu vs Réel sur les dépenses déjà confirmées */
  budgetTracking: {
    confirmedCount: number;
    totalPlannedOfConfirmedXof: number;
    totalActualOfConfirmedXof: number;
    /** actual - planned : positif = dépassement, négatif = économie */
    varianceXof: number;
  };
}

/**
 * Service de prévision de trésorerie (Trésorerie réelle vs Dépenses prévisionnelles).
 * Pure TypeScript — zéro import NestJS ou Supabase.
 */
export class TreasuryForecastService {
  calculate(input: TreasuryForecastInput): TreasuryForecastResult {
    const todayIso =
      input.referenceDateIso ?? new Date().toISOString().slice(0, 10);
    const horizonDays = Math.min(Math.max(input.horizonDays ?? 30, 1), 365);

    const addDays = (baseIso: string, days: number): string => {
      const [y, m, d] = baseIso.split('-').map((n) => Number.parseInt(n, 10));
      const dt = new Date(Date.UTC(y, m - 1, d + days));
      return dt.toISOString().slice(0, 10);
    };

    const in7DaysIso = addDays(todayIso, 7);
    const horizonEndIso = addDays(todayIso, horizonDays);

    let overduePlannedXof = 0;
    let overdueCount = 0;
    let dueTodayXof = 0;
    let dueTodayCount = 0;
    let dueNext7DaysXof = 0;
    let dueNext7DaysCount = 0;
    let committedWithinHorizonXof = 0;

    let confirmedCount = 0;
    let totalPlannedOfConfirmedXof = 0;
    let totalActualOfConfirmedXof = 0;

    for (const item of input.plannedExpenses) {
      if (item.deletedAt) continue;

      if (item.status === 'confirmed') {
        confirmedCount += 1;
        totalPlannedOfConfirmedXof += item.plannedAmountXof;
        totalActualOfConfirmedXof +=
          item.actualAmountXof ?? item.plannedAmountXof;
        continue;
      }

      if (item.status !== 'planned') continue;

      if (item.dueDate < todayIso) {
        overduePlannedXof += item.plannedAmountXof;
        overdueCount += 1;
      } else if (item.dueDate === todayIso) {
        dueTodayXof += item.plannedAmountXof;
        dueTodayCount += 1;
      }

      if (item.dueDate >= todayIso && item.dueDate <= in7DaysIso) {
        dueNext7DaysXof += item.plannedAmountXof;
        dueNext7DaysCount += 1;
      }

      if (item.dueDate <= horizonEndIso) {
        committedWithinHorizonXof += item.plannedAmountXof;
      }
    }

    const projectedAvailableXof =
      input.currentTreasuryXof - committedWithinHorizonXof;
    const hasTreasuryTension = projectedAvailableXof < 0;

    // --- Contrôle de dépassement Jour / Semaine / Mois ---
    const [refY, refM, refD] = todayIso
      .split('-')
      .map((n) => Number.parseInt(n, 10));
    const refUtc = new Date(Date.UTC(refY, refM - 1, refD));
    // Semaine ISO : lundi -> dimanche
    const dayOfWeek = (refUtc.getUTCDay() + 6) % 7; // 0=Lundi .. 6=Dimanche
    const weekStartIso = addDays(todayIso, -dayOfWeek);
    const weekEndIso = addDays(weekStartIso, 6);
    const monthStartIso = `${todayIso.slice(0, 7)}-01`;
    const monthEndIso = new Date(Date.UTC(refY, refM, 0))
      .toISOString()
      .slice(0, 10);

    const activePlanned = input.plannedExpenses.filter(
      (p) => !p.deletedAt && p.status !== 'cancelled',
    );
    const realExpenses = (input.transactions ?? []).filter(
      (t) =>
        t.direction === 'out' &&
        t.accountNature !== 'transfer' &&
        Boolean(t.entryDate),
    );

    /**
     * Projette les occurrences d'une dépense prévue dans [periodStartIso, periodEndIso].
     * - Une dépense déjà `confirmed` ou `recurrence === 'none'` compte pour sa seule `dueDate`
     *   (évite tout double comptage puisque la confirmation crée déjà l'occurrence suivante).
     * - Une dépense `planned` récurrente (`daily`, `weekly`, `monthly`, etc.) est projetée
     *   sur toute la période en respectant `dueDate` et `recurrenceEndDate`.
     */
    const countOccurrencesInRange = (
      item: PlannedExpense,
      periodStartIso: string,
      periodEndIso: string,
    ): { count: number; firstOccurrenceIso: string | null } => {
      if (item.status === 'confirmed' || item.recurrence === 'none') {
        const inside =
          item.dueDate >= periodStartIso && item.dueDate <= periodEndIso;
        return {
          count: inside ? 1 : 0,
          firstOccurrenceIso: inside ? item.dueDate : null,
        };
      }

      let count = 0;
      let firstOccurrenceIso: string | null = null;
      let cursor: string | null = item.dueDate;
      let guard = 0;

      while (cursor && cursor <= periodEndIso && guard < 366) {
        if (item.recurrenceEndDate && cursor > item.recurrenceEndDate) {
          break;
        }
        if (cursor >= periodStartIso) {
          count += 1;
          if (!firstOccurrenceIso) {
            firstOccurrenceIso = cursor;
          }
        }
        cursor = computeNextDueDate(cursor, item.recurrence);
        guard += 1;
      }

      return { count, firstOccurrenceIso };
    };

    const buildPeriodControl = (
      periodStartIso: string,
      periodEndIso: string,
      explicitLimitXof: number,
    ): PeriodSpendingControl => {
      // Priorité aux plafonds explicites (organization_spending_limits) lorsqu'ils sont définis (> 0)
      if (explicitLimitXof > 0) {
        const actualSpentXof = realExpenses
          .filter(
            (t) =>
              t.entryDate! >= periodStartIso && t.entryDate! <= periodEndIso,
          )
          .reduce((sum, t) => sum + t.amountXof, 0);

        const overrunXof =
          actualSpentXof > explicitLimitXof
            ? actualSpentXof - explicitLimitXof
            : 0;
        const remainingXof = Math.max(0, explicitLimitXof - actualSpentXof);
        const usagePct =
          Math.round((actualSpentXof / explicitLimitXof) * 1000) / 10;

        return {
          plannedBudgetXof: explicitLimitXof,
          actualSpentXof,
          remainingXof,
          overrunXof,
          usagePct,
          isExceeded: overrunXof > 0,
        };
      }

      // Fallback sur les dépenses prévisionnelles si aucun plafond explicite n'est défini
      let plannedBudgetXof = 0;
      let earliestBudgetDateIso: string | null = null;

      for (const item of activePlanned) {
        const { count, firstOccurrenceIso } = countOccurrencesInRange(
          item,
          periodStartIso,
          periodEndIso,
        );
        if (count > 0) {
          plannedBudgetXof += count * item.plannedAmountXof;
          if (
            firstOccurrenceIso &&
            (!earliestBudgetDateIso ||
              firstOccurrenceIso < earliestBudgetDateIso)
          ) {
            earliestBudgetDateIso = firstOccurrenceIso;
          }
        }
      }

      // Ne compare les dépenses réelles qu'à partir de la 1re date couverte par le budget
      // sur la période, afin qu'un historique antérieur ne provoque pas de faux positif.
      const effectiveStartIso = earliestBudgetDateIso ?? periodStartIso;
      const actualSpentXof = realExpenses
        .filter(
          (t) =>
            t.entryDate! >= effectiveStartIso && t.entryDate! <= periodEndIso,
        )
        .reduce((sum, t) => sum + t.amountXof, 0);

      const overrunXof =
        plannedBudgetXof > 0 && actualSpentXof > plannedBudgetXof
          ? actualSpentXof - plannedBudgetXof
          : 0;
      const remainingXof = Math.max(0, plannedBudgetXof - actualSpentXof);
      const usagePct =
        plannedBudgetXof > 0
          ? Math.round((actualSpentXof / plannedBudgetXof) * 1000) / 10
          : null;

      return {
        plannedBudgetXof,
        actualSpentXof,
        remainingXof,
        overrunXof,
        usagePct,
        isExceeded: overrunXof > 0,
      };
    };

    const lim = input.spendingLimits;
    const todayControl = buildPeriodControl(
      todayIso,
      todayIso,
      lim?.effectiveDailyLimitXof ?? 0,
    );
    const weekControl = buildPeriodControl(
      weekStartIso,
      weekEndIso,
      lim?.effectiveWeeklyLimitXof ?? 0,
    );
    const monthControl = buildPeriodControl(
      monthStartIso,
      monthEndIso,
      lim?.effectiveMonthlyLimitXof ?? 0,
    );

    const alertMessages: string[] = [];
    if (todayControl.isExceeded) {
      alertMessages.push(
        `Dépassement journalier : ${todayControl.actualSpentXof} XOF dépensés pour ${todayControl.plannedBudgetXof} XOF prévus aujourd'hui (+${todayControl.overrunXof} XOF).`,
      );
    }
    if (weekControl.isExceeded) {
      alertMessages.push(
        `Dépassement hebdomadaire : ${weekControl.actualSpentXof} XOF dépensés pour ${weekControl.plannedBudgetXof} XOF prévus cette semaine (+${weekControl.overrunXof} XOF).`,
      );
    }
    if (monthControl.isExceeded) {
      alertMessages.push(
        `Dépassement mensuel : ${monthControl.actualSpentXof} XOF dépensés pour ${monthControl.plannedBudgetXof} XOF prévus ce mois (+${monthControl.overrunXof} XOF).`,
      );
    }
    if (hasTreasuryTension) {
      alertMessages.push(
        `Tension de trésorerie : il manque ${Math.abs(projectedAvailableXof)} XOF pour couvrir les dépenses prévues sur ${horizonDays} jours.`,
      );
    }

    return {
      referenceDate: todayIso,
      horizonDays,
      currentTreasuryXof: input.currentTreasuryXof,
      overduePlannedXof,
      overdueCount,
      dueTodayXof,
      dueTodayCount,
      dueNext7DaysXof,
      dueNext7DaysCount,
      committedWithinHorizonXof,
      projectedAvailableXof,
      hasTreasuryTension,
      tensionShortfallXof: hasTreasuryTension
        ? Math.abs(projectedAvailableXof)
        : 0,
      spendingControl: {
        today: todayControl,
        week: weekControl,
        month: monthControl,
        shouldBlinkAlert: alertMessages.length > 0,
        alertMessages,
      },
      budgetTracking: {
        confirmedCount,
        totalPlannedOfConfirmedXof,
        totalActualOfConfirmedXof,
        varianceXof: totalActualOfConfirmedXof - totalPlannedOfConfirmedXof,
      },
    };
  }
}
