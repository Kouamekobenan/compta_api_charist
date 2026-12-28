import { Injectable } from '@nestjs/common';
import type { UserRequestContext } from '../../../application/ports/organization.repository.js';
import type {
  CreatePlannedExpenseInput,
  ListPlannedExpensesFilter,
  PlannedExpenseRepositoryPort,
  UpdatePlannedExpenseInput,
} from '../../../application/ports/planned-expense.repository.js';
import { DomainError } from '../../../domain/common/domain-error.js';
import type {
  PlannedExpense,
  PlannedExpenseRecurrence,
  PlannedExpenseStatus,
} from '../../../domain/entities/planned-expense.entity.js';
import { SupabaseUserClientFactory } from '../supabase-clients.js';

interface PlannedExpenseRow {
  id: string;
  organization_id: string;
  fiscal_year_id: string;
  due_date: string;
  label: string;
  account_id: string;
  payment_support_id: string;
  supplier_id: string | null;
  planned_amount_xof: number;
  actual_amount_xof: number | null;
  status: PlannedExpenseStatus;
  recurrence: PlannedExpenseRecurrence;
  recurrence_end_date: string | null;
  parent_planned_expense_id: string | null;
  transaction_id: string | null;
  confirmed_at: string | null;
  confirmed_by: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  version: number;
  deleted_at: string | null;
}

@Injectable()
export class SupabasePlannedExpenseRepository
  implements PlannedExpenseRepositoryPort
{
  constructor(private readonly clientFactory: SupabaseUserClientFactory) {}

  async list(
    ctx: UserRequestContext,
    organizationId: string,
    filter?: ListPlannedExpensesFilter,
  ): Promise<PlannedExpense[]> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    let query = client
      .from('planned_expenses')
      .select('*')
      .eq('organization_id', organizationId)
      .is('deleted_at', null)
      .order('due_date', { ascending: true });

    if (filter?.fiscalYearId) {
      query = query.eq('fiscal_year_id', filter.fiscalYearId);
    }
    if (filter?.status) {
      query = query.eq('status', filter.status);
    }
    if (filter?.fromDate) {
      query = query.gte('due_date', filter.fromDate);
    }
    if (filter?.toDate) {
      query = query.lte('due_date', filter.toDate);
    }

    const { data, error } = await query.returns<PlannedExpenseRow[]>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return (data ?? []).map((r) => this.mapRow(r));
  }

  async findById(
    ctx: UserRequestContext,
    organizationId: string,
    id: string,
  ): Promise<PlannedExpense | null> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('planned_expenses')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('id', id)
      .is('deleted_at', null)
      .maybeSingle<PlannedExpenseRow>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return data ? this.mapRow(data) : null;
  }

  async create(
    ctx: UserRequestContext,
    input: CreatePlannedExpenseInput,
  ): Promise<PlannedExpense> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('planned_expenses')
      .insert({
        id: input.id,
        organization_id: input.organizationId,
        fiscal_year_id: input.fiscalYearId,
        due_date: input.dueDate,
        label: input.label,
        account_id: input.accountId,
        payment_support_id: input.paymentSupportId,
        supplier_id: input.supplierId ?? null,
        planned_amount_xof: input.plannedAmountXof,
        recurrence: input.recurrence,
        recurrence_end_date: input.recurrenceEndDate ?? null,
        parent_planned_expense_id: input.parentPlannedExpenseId ?? null,
        notes: input.notes ?? null,
        created_by: ctx.userId,
      })
      .select('*')
      .single<PlannedExpenseRow>();

    if (error || !data) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        error?.message ?? 'Impossible de créer la dépense prévisionnelle.',
      );
    }
    return this.mapRow(data);
  }

  async update(
    ctx: UserRequestContext,
    organizationId: string,
    id: string,
    patch: UpdatePlannedExpenseInput,
  ): Promise<PlannedExpense> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const payload: Record<string, unknown> = {};
    if (patch.dueDate !== undefined) payload['due_date'] = patch.dueDate;
    if (patch.label !== undefined) payload['label'] = patch.label.trim();
    if (patch.accountId !== undefined) payload['account_id'] = patch.accountId;
    if (patch.paymentSupportId !== undefined) {
      payload['payment_support_id'] = patch.paymentSupportId;
    }
    if (patch.supplierId !== undefined) {
      payload['supplier_id'] = patch.supplierId;
    }
    if (patch.plannedAmountXof !== undefined) {
      payload['planned_amount_xof'] = patch.plannedAmountXof;
    }
    if (patch.recurrence !== undefined) {
      payload['recurrence'] = patch.recurrence;
    }
    if (patch.recurrenceEndDate !== undefined) {
      payload['recurrence_end_date'] = patch.recurrenceEndDate;
    }
    if (patch.notes !== undefined) payload['notes'] = patch.notes;

    const { data, error } = await client
      .from('planned_expenses')
      .update(payload)
      .eq('organization_id', organizationId)
      .eq('id', id)
      .eq('status', 'planned')
      .select('*')
      .single<PlannedExpenseRow>();

    if (error || !data) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        error?.message ?? 'Impossible de modifier la dépense prévisionnelle.',
      );
    }
    return this.mapRow(data);
  }

  async markConfirmed(
    ctx: UserRequestContext,
    organizationId: string,
    id: string,
    params: {
      actualAmountXof: number;
      transactionId: string;
      confirmedAt: string;
      confirmedBy: string;
    },
  ): Promise<PlannedExpense> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('planned_expenses')
      .update({
        status: 'confirmed',
        actual_amount_xof: params.actualAmountXof,
        transaction_id: params.transactionId,
        confirmed_at: params.confirmedAt,
        confirmed_by: params.confirmedBy,
      })
      .eq('organization_id', organizationId)
      .eq('id', id)
      .eq('status', 'planned')
      .select('*')
      .single<PlannedExpenseRow>();

    if (error || !data) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        error?.message ?? 'Impossible de confirmer la dépense prévisionnelle.',
      );
    }
    return this.mapRow(data);
  }

  async markCancelled(
    ctx: UserRequestContext,
    organizationId: string,
    id: string,
  ): Promise<PlannedExpense> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('planned_expenses')
      .update({ status: 'cancelled' })
      .eq('organization_id', organizationId)
      .eq('id', id)
      .eq('status', 'planned')
      .select('*')
      .single<PlannedExpenseRow>();

    if (error || !data) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        error?.message ?? 'Impossible d’annuler la dépense prévisionnelle.',
      );
    }
    return this.mapRow(data);
  }

  private mapRow(r: PlannedExpenseRow): PlannedExpense {
    return {
      id: r.id,
      organizationId: r.organization_id,
      fiscalYearId: r.fiscal_year_id,
      dueDate: r.due_date,
      label: r.label,
      accountId: r.account_id,
      paymentSupportId: r.payment_support_id,
      supplierId: r.supplier_id,
      plannedAmountXof: Number(r.planned_amount_xof),
      actualAmountXof:
        r.actual_amount_xof !== null ? Number(r.actual_amount_xof) : null,
      status: r.status,
      recurrence: r.recurrence,
      recurrenceEndDate: r.recurrence_end_date,
      parentPlannedExpenseId: r.parent_planned_expense_id,
      transactionId: r.transaction_id,
      confirmedAt: r.confirmed_at,
      confirmedBy: r.confirmed_by,
      notes: r.notes,
      createdBy: r.created_by,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      version: r.version,
      deletedAt: r.deleted_at,
    };
  }
}
