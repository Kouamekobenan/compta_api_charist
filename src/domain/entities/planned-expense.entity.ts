export const PLANNED_EXPENSE_STATUSES = [
  'planned',
  'confirmed',
  'cancelled',
] as const;
export type PlannedExpenseStatus = (typeof PLANNED_EXPENSE_STATUSES)[number];

export const PLANNED_EXPENSE_RECURRENCES = [
  'none',
  'daily',
  'weekly',
  'monthly',
  'quarterly',
  'yearly',
] as const;
export type PlannedExpenseRecurrence =
  (typeof PLANNED_EXPENSE_RECURRENCES)[number];

export interface PlannedExpense {
  id: string;
  organizationId: string;
  fiscalYearId: string;
  dueDate: string; // YYYY-MM-DD
  label: string;
  accountId: string;
  paymentSupportId: string;
  supplierId: string | null;
  plannedAmountXof: number;
  actualAmountXof: number | null;
  status: PlannedExpenseStatus;
  recurrence: PlannedExpenseRecurrence;
  recurrenceEndDate: string | null;
  parentPlannedExpenseId: string | null;
  transactionId: string | null;
  confirmedAt: string | null;
  confirmedBy: string | null;
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
  deletedAt: string | null;
}

/**
 * Calcule la prochaine date d'échéance (YYYY-MM-DD) selon la récurrence choisie :
 * daily (+1 jour), weekly (+7 jours), monthly (+1 mois), quarterly (+3 mois), yearly (+1 an).
 */
export function computeNextDueDate(
  dueDateIso: string,
  recurrence: PlannedExpenseRecurrence,
): string | null {
  if (recurrence === 'none') return null;

  const [y, m, d] = dueDateIso.split('-').map((n) => Number.parseInt(n, 10));
  const date = new Date(Date.UTC(y, m - 1, d));

  switch (recurrence) {
    case 'daily':
      date.setUTCDate(date.getUTCDate() + 1);
      break;
    case 'weekly':
      date.setUTCDate(date.getUTCDate() + 7);
      break;
    case 'monthly':
      date.setUTCMonth(date.getUTCMonth() + 1);
      break;
    case 'quarterly':
      date.setUTCMonth(date.getUTCMonth() + 3);
      break;
    case 'yearly':
      date.setUTCFullYear(date.getUTCFullYear() + 1);
      break;
  }

  return date.toISOString().slice(0, 10);
}
