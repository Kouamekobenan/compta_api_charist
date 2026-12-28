import type {
  PlannedExpense,
  PlannedExpenseRecurrence,
  PlannedExpenseStatus,
} from '../../domain/entities/planned-expense.entity.js';
import type { UserRequestContext } from './organization.repository.js';

export interface CreatePlannedExpenseInput {
  id: string;
  organizationId: string;
  fiscalYearId: string;
  dueDate: string;
  label: string;
  accountId: string;
  paymentSupportId: string;
  supplierId?: string | null;
  plannedAmountXof: number;
  recurrence: PlannedExpenseRecurrence;
  recurrenceEndDate?: string | null;
  parentPlannedExpenseId?: string | null;
  notes?: string | null;
}

export interface UpdatePlannedExpenseInput {
  dueDate?: string;
  label?: string;
  accountId?: string;
  paymentSupportId?: string;
  supplierId?: string | null;
  plannedAmountXof?: number;
  recurrence?: PlannedExpenseRecurrence;
  recurrenceEndDate?: string | null;
  notes?: string | null;
}

export interface ListPlannedExpensesFilter {
  fiscalYearId?: string;
  status?: PlannedExpenseStatus;
  fromDate?: string;
  toDate?: string;
}

export interface PlannedExpenseRepositoryPort {
  list(
    ctx: UserRequestContext,
    organizationId: string,
    filter?: ListPlannedExpensesFilter,
  ): Promise<PlannedExpense[]>;

  findById(
    ctx: UserRequestContext,
    organizationId: string,
    id: string,
  ): Promise<PlannedExpense | null>;

  create(
    ctx: UserRequestContext,
    input: CreatePlannedExpenseInput,
  ): Promise<PlannedExpense>;

  update(
    ctx: UserRequestContext,
    organizationId: string,
    id: string,
    patch: UpdatePlannedExpenseInput,
  ): Promise<PlannedExpense>;

  markConfirmed(
    ctx: UserRequestContext,
    organizationId: string,
    id: string,
    params: {
      actualAmountXof: number;
      transactionId: string;
      confirmedAt: string;
      confirmedBy: string;
    },
  ): Promise<PlannedExpense>;

  markCancelled(
    ctx: UserRequestContext,
    organizationId: string,
    id: string,
  ): Promise<PlannedExpense>;
}

export const PLANNED_EXPENSE_REPOSITORY_PORT = Symbol(
  'PLANNED_EXPENSE_REPOSITORY_PORT',
);
