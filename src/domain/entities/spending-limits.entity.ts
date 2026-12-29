export interface OrganizationSpendingLimits {
  organizationId: string;
  dailyLimitXof: number | null;
  weeklyLimitXof: number | null;
  monthlyLimitXof: number | null;
  autoComputeFromDaily: boolean;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface EffectiveSpendingLimits {
  organizationId: string;
  dailyLimitXof: number | null;
  weeklyLimitXof: number | null;
  monthlyLimitXof: number | null;
  effectiveDailyLimitXof: number;
  effectiveWeeklyLimitXof: number;
  effectiveMonthlyLimitXof: number;
  autoComputeFromDaily: boolean;
  updatedAt: string | null;
}

export function getDaysInMonth(referenceDateIso: string): number {
  const [y, m] = referenceDateIso
    .split('-')
    .map((n) => Number.parseInt(n, 10));
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Calcule les plafonds effectifs (jour / semaine / mois).
 * Si autoComputeFromDaily === true et dailyLimitXof > 0 :
 * - effectiveWeeklyLimitXof = dailyLimitXof * 7 (si weeklyLimitXof est null)
 * - effectiveMonthlyLimitXof = dailyLimitXof * nbJoursDuMoisCourant (si monthlyLimitXof est null)
 */
export function computeEffectiveSpendingLimits(
  limits: OrganizationSpendingLimits,
  referenceDateIso = new Date().toISOString().slice(0, 10),
): EffectiveSpendingLimits {
  const effectiveDailyLimitXof =
    limits.dailyLimitXof !== null && limits.dailyLimitXof > 0
      ? limits.dailyLimitXof
      : 0;

  const daysInMonth = getDaysInMonth(referenceDateIso);

  const effectiveWeeklyLimitXof =
    limits.weeklyLimitXof !== null
      ? limits.weeklyLimitXof
      : limits.autoComputeFromDaily && effectiveDailyLimitXof > 0
        ? effectiveDailyLimitXof * 7
        : 0;

  const effectiveMonthlyLimitXof =
    limits.monthlyLimitXof !== null
      ? limits.monthlyLimitXof
      : limits.autoComputeFromDaily && effectiveDailyLimitXof > 0
        ? effectiveDailyLimitXof * daysInMonth
        : 0;

  return {
    organizationId: limits.organizationId,
    dailyLimitXof: limits.dailyLimitXof,
    weeklyLimitXof: limits.weeklyLimitXof,
    monthlyLimitXof: limits.monthlyLimitXof,
    effectiveDailyLimitXof,
    effectiveWeeklyLimitXof,
    effectiveMonthlyLimitXof,
    autoComputeFromDaily: limits.autoComputeFromDaily,
    updatedAt: limits.updatedAt,
  };
}
