import { Injectable } from '@nestjs/common';
import type {
  CreateAccountInput,
  CreateFiscalYearInput,
  CreatePaymentSupportInput,
  CreateTransactionInput,
  CreateTransferInput,
  LedgerRepositoryPort,
  ListTransactionsFilter,
  UpdatePaymentSupportInput,
  UpsertInventoryInput,
  UpsertOpeningBalanceInput,
} from '../../../application/ports/ledger.repository.js';
import type { UserRequestContext } from '../../../application/ports/organization.repository.js';
import { DomainError } from '../../../domain/common/domain-error.js';
import type {
  Account,
  PaymentSupport,
} from '../../../domain/entities/core.entities.js';
import type {
  FiscalYear,
  Inventory,
  LedgerTransactionForCalc,
  OpeningBalance,
  Transaction,
  Transfer,
} from '../../../domain/entities/ledger.entities.js';
import type {
  AccountNature,
  PaymentSupportType,
} from '../../../domain/value-objects/enums.js';
import { SupabaseUserClientFactory } from '../supabase-clients.js';

interface AccountRow {
  id: string;
  organization_id: string;
  smt_code: string;
  label: string;
  nature: AccountNature;
  template_id: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  version: number;
  deleted_at: string | null;
}

interface PaymentSupportRow {
  id: string;
  organization_id: string;
  name: string;
  type: PaymentSupportType;
  allow_negative: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  version: number;
  deleted_at: string | null;
}

interface FiscalYearRow {
  id: string;
  organization_id: string;
  label: string;
  start_date: string;
  end_date: string;
  status: FiscalYear['status'];
  closed_at: string | null;
  closed_by: string | null;
  created_at: string;
  updated_at: string;
  version: number;
  deleted_at: string | null;
}

interface OpeningBalanceRow {
  id: string;
  organization_id: string;
  fiscal_year_id: string;
  opening_capital_xof: number;
  opening_cash_by_support: Record<string, number>;
  opening_stock_xof: number;
  opening_receivables_xof: number;
  opening_payables_xof: number;
  opening_equipment_xof: number;
  opening_loans_xof: number;
  created_at: string;
  updated_at: string;
  version: number;
  deleted_at: string | null;
}

interface TransactionRow {
  id: string;
  organization_id: string;
  fiscal_year_id: string;
  entry_date: string;
  server_recorded_at: string;
  piece_number: string | null;
  label: string;
  payment_support_id: string;
  direction: Transaction['direction'];
  account_id: string;
  amount_xof: number;
  status: Transaction['status'];
  reversal_of_id: string | null;
  transfer_id: string | null;
  invoice_id: string | null;
  customer_id: string | null;
  supplier_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  version: number;
  deleted_at: string | null;
}

interface TransactionCalcJoinRow {
  id: string;
  entry_date: string;
  payment_support_id: string;
  direction: Transaction['direction'];
  amount_xof: number;
  accounts: { nature: AccountNature; smt_code: string; label: string } | null;
}

interface TransferRow {
  id: string;
  organization_id: string;
  fiscal_year_id: string;
  transfer_date: string;
  from_support_id: string;
  to_support_id: string;
  amount_xof: number;
  label: string;
  out_transaction_id: string | null;
  in_transaction_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  version: number;
  deleted_at: string | null;
}

interface InventoryRow {
  id: string;
  organization_id: string;
  fiscal_year_id: string;
  inventory_date: string;
  closing_stock_xof: number;
  closing_receivables_xof: number;
  closing_payables_xof: number;
  closing_equipment_xof: number;
  depreciation_xof: number;
  closing_loans_xof: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
  version: number;
  deleted_at: string | null;
}

@Injectable()
export class SupabaseLedgerRepository implements LedgerRepositoryPort {
  constructor(private readonly clientFactory: SupabaseUserClientFactory) {}

  // --- Accounts ---

  async listAccounts(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<Account[]> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('accounts')
      .select('*')
      .eq('organization_id', organizationId)
      .is('deleted_at', null)
      .order('smt_code', { ascending: true })
      .returns<AccountRow[]>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return (data ?? []).map((r) => this.mapAccount(r));
  }

  async findAccountById(
    ctx: UserRequestContext,
    organizationId: string,
    accountId: string,
  ): Promise<Account | null> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('accounts')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('id', accountId)
      .is('deleted_at', null)
      .maybeSingle<AccountRow>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return data ? this.mapAccount(data) : null;
  }

  async createAccount(
    ctx: UserRequestContext,
    input: CreateAccountInput,
  ): Promise<Account> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('accounts')
      .insert({
        id: input.id,
        organization_id: input.organizationId,
        smt_code: input.smtCode,
        label: input.label,
        nature: input.nature,
      })
      .select('*')
      .single<AccountRow>();
    if (error || !data) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        error?.message ?? 'Impossible de créer le compte.',
      );
    }
    return this.mapAccount(data);
  }

  // --- Payment supports ---

  async listPaymentSupports(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<PaymentSupport[]> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('payment_supports')
      .select('*')
      .eq('organization_id', organizationId)
      .is('deleted_at', null)
      .order('created_at', { ascending: true })
      .returns<PaymentSupportRow[]>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return (data ?? []).map((r) => this.mapSupport(r));
  }

  async findPaymentSupportById(
    ctx: UserRequestContext,
    organizationId: string,
    supportId: string,
  ): Promise<PaymentSupport | null> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('payment_supports')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('id', supportId)
      .is('deleted_at', null)
      .maybeSingle<PaymentSupportRow>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return data ? this.mapSupport(data) : null;
  }

  async createPaymentSupport(
    ctx: UserRequestContext,
    input: CreatePaymentSupportInput,
  ): Promise<PaymentSupport> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('payment_supports')
      .insert({
        id: input.id,
        organization_id: input.organizationId,
        name: input.name,
        type: input.type,
        allow_negative: input.allowNegative,
      })
      .select('*')
      .single<PaymentSupportRow>();
    if (error || !data) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        error?.message ?? 'Impossible de créer le support de paiement.',
      );
    }
    return this.mapSupport(data);
  }

  async updatePaymentSupport(
    ctx: UserRequestContext,
    organizationId: string,
    supportId: string,
    patch: UpdatePaymentSupportInput,
  ): Promise<PaymentSupport> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const payload: Record<string, unknown> = {};
    if (patch.name !== undefined) payload['name'] = patch.name;
    if (patch.allowNegative !== undefined) {
      payload['allow_negative'] = patch.allowNegative;
    }
    if (patch.isActive !== undefined) payload['is_active'] = patch.isActive;

    const { data, error } = await client
      .from('payment_supports')
      .update(payload)
      .eq('organization_id', organizationId)
      .eq('id', supportId)
      .is('deleted_at', null)
      .select('*')
      .single<PaymentSupportRow>();

    if (error || !data) {
      throw new DomainError(
        'FORBIDDEN',
        error?.message ?? 'Impossible de modifier le support de paiement.',
      );
    }
    return this.mapSupport(data);
  }

  async countTransactionsForSupport(
    ctx: UserRequestContext,
    organizationId: string,
    supportId: string,
  ): Promise<number> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { count, error } = await client
      .from('transactions')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', organizationId)
      .eq('payment_support_id', supportId)
      .is('deleted_at', null);

    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return count ?? 0;
  }

  async softDeletePaymentSupport(
    ctx: UserRequestContext,
    organizationId: string,
    supportId: string,
  ): Promise<void> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { error } = await client
      .from('payment_supports')
      .update({
        is_active: false,
        deleted_at: new Date().toISOString(),
      })
      .eq('organization_id', organizationId)
      .eq('id', supportId);

    if (error) throw new DomainError('FORBIDDEN', error.message);
  }

  // --- Fiscal years & opening balances ---

  async listFiscalYears(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<FiscalYear[]> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('fiscal_years')
      .select('*')
      .eq('organization_id', organizationId)
      .is('deleted_at', null)
      .order('start_date', { ascending: false })
      .returns<FiscalYearRow[]>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return (data ?? []).map((r) => this.mapFiscalYear(r));
  }

  async findFiscalYearById(
    ctx: UserRequestContext,
    organizationId: string,
    fiscalYearId: string,
  ): Promise<FiscalYear | null> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('fiscal_years')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('id', fiscalYearId)
      .is('deleted_at', null)
      .maybeSingle<FiscalYearRow>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return data ? this.mapFiscalYear(data) : null;
  }

  async createFiscalYear(
    ctx: UserRequestContext,
    input: CreateFiscalYearInput,
  ): Promise<FiscalYear> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('fiscal_years')
      .insert({
        id: input.id,
        organization_id: input.organizationId,
        label: input.label,
        start_date: input.startDate,
        end_date: input.endDate,
      })
      .select('*')
      .single<FiscalYearRow>();
    if (error || !data) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        error?.message ?? 'Impossible de créer l’exercice.',
      );
    }
    return this.mapFiscalYear(data);
  }

  async closeFiscalYear(
    ctx: UserRequestContext,
    organizationId: string,
    fiscalYearId: string,
  ): Promise<FiscalYear> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('fiscal_years')
      .update({
        status: 'closed',
        closed_at: new Date().toISOString(),
        closed_by: ctx.userId,
      })
      .eq('organization_id', organizationId)
      .eq('id', fiscalYearId)
      .eq('status', 'open')
      .select('*')
      .single<FiscalYearRow>();

    if (error || !data) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        error?.message ?? 'Impossible de clôturer l’exercice.',
      );
    }
    return this.mapFiscalYear(data);
  }

  async findOpeningBalance(
    ctx: UserRequestContext,
    organizationId: string,
    fiscalYearId: string,
  ): Promise<OpeningBalance | null> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('opening_balances')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('fiscal_year_id', fiscalYearId)
      .is('deleted_at', null)
      .maybeSingle<OpeningBalanceRow>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return data ? this.mapOpeningBalance(data) : null;
  }

  async upsertOpeningBalance(
    ctx: UserRequestContext,
    input: UpsertOpeningBalanceInput,
  ): Promise<OpeningBalance> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('opening_balances')
      .upsert(
        {
          id: input.id,
          organization_id: input.organizationId,
          fiscal_year_id: input.fiscalYearId,
          opening_capital_xof: input.openingCapitalXof,
          opening_cash_by_support: input.openingCashBySupport,
          opening_stock_xof: input.openingStockXof,
          opening_receivables_xof: input.openingReceivablesXof,
          opening_payables_xof: input.openingPayablesXof,
          opening_equipment_xof: input.openingEquipmentXof,
          opening_loans_xof: input.openingLoansXof,
        },
        { onConflict: 'organization_id,fiscal_year_id' },
      )
      .select('*')
      .single<OpeningBalanceRow>();
    if (error || !data) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        error?.message ?? 'Impossible d’enregistrer la situation de départ.',
      );
    }
    return this.mapOpeningBalance(data);
  }

  // --- Transactions & Transfers ---

  async listTransactions(
    ctx: UserRequestContext,
    organizationId: string,
    filter?: ListTransactionsFilter,
  ): Promise<Transaction[]> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    let query = client
      .from('transactions')
      .select('*')
      .eq('organization_id', organizationId)
      .is('deleted_at', null)
      .order('entry_date', { ascending: false })
      .order('server_recorded_at', { ascending: false });

    if (filter?.fiscalYearId) {
      query = query.eq('fiscal_year_id', filter.fiscalYearId);
    }
    if (filter?.paymentSupportId) {
      query = query.eq('payment_support_id', filter.paymentSupportId);
    }
    if (filter?.accountId) {
      query = query.eq('account_id', filter.accountId);
    }
    if (filter?.direction) {
      query = query.eq('direction', filter.direction);
    }
    if (filter?.fromDate) {
      query = query.gte('entry_date', filter.fromDate);
    }
    if (filter?.toDate) {
      query = query.lte('entry_date', filter.toDate);
    }

    const { data, error } = await query.returns<TransactionRow[]>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return (data ?? []).map((r) => this.mapTransaction(r));
  }

  async listTransactionsForCalculation(
    ctx: UserRequestContext,
    organizationId: string,
    fiscalYearId: string,
  ): Promise<LedgerTransactionForCalc[]> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('transactions')
      .select('id, entry_date, payment_support_id, direction, amount_xof, accounts(nature, smt_code, label)')
      .eq('organization_id', organizationId)
      .eq('fiscal_year_id', fiscalYearId)
      .is('deleted_at', null)
      .returns<TransactionCalcJoinRow[]>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);

    return (data ?? []).map((r) => ({
      id: r.id,
      entryDate: r.entry_date,
      paymentSupportId: r.payment_support_id,
      direction: r.direction,
      amountXof: Number(r.amount_xof),
      accountNature: r.accounts?.nature ?? 'expense',
      smtCode: r.accounts?.smt_code ?? '',
      accountLabel: r.accounts?.label ?? r.accounts?.smt_code ?? '',
    }));
  }

  async findTransactionById(
    ctx: UserRequestContext,
    organizationId: string,
    transactionId: string,
  ): Promise<Transaction | null> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('transactions')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('id', transactionId)
      .is('deleted_at', null)
      .maybeSingle<TransactionRow>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return data ? this.mapTransaction(data) : null;
  }

  async getSupportCurrentBalanceXof(
    ctx: UserRequestContext,
    organizationId: string,
    fiscalYearId: string,
    supportId: string,
  ): Promise<number> {
    const ob = await this.findOpeningBalance(ctx, organizationId, fiscalYearId);
    const opening = ob?.openingCashBySupport[supportId] ?? 0;

    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('transactions')
      .select('direction, amount_xof')
      .eq('organization_id', organizationId)
      .eq('fiscal_year_id', fiscalYearId)
      .eq('payment_support_id', supportId)
      .is('deleted_at', null)
      .returns<Array<{ direction: 'in' | 'out'; amount_xof: number }>>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);

    return (data ?? []).reduce((balance, row) => {
      const amount = Number(row.amount_xof);
      return row.direction === 'in' ? balance + amount : balance - amount;
    }, opening);
  }

  async createTransaction(
    ctx: UserRequestContext,
    input: CreateTransactionInput,
  ): Promise<Transaction> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('transactions')
      .insert({
        id: input.id,
        organization_id: input.organizationId,
        fiscal_year_id: input.fiscalYearId,
        entry_date: input.entryDate,
        piece_number: input.pieceNumber ?? null,
        label: input.label,
        payment_support_id: input.paymentSupportId,
        direction: input.direction,
        account_id: input.accountId,
        amount_xof: input.amountXof,
        reversal_of_id: input.reversalOfId ?? null,
        transfer_id: input.transferId ?? null,
        invoice_id: input.invoiceId ?? null,
        customer_id: input.customerId ?? null,
        supplier_id: input.supplierId ?? null,
        created_by: ctx.userId,
      })
      .select('*')
      .single<TransactionRow>();

    if (error || !data) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        error?.message ?? 'Impossible d’enregistrer l’écriture.',
      );
    }
    return this.mapTransaction(data);
  }

  async reverseTransaction(
    ctx: UserRequestContext,
    organizationId: string,
    originalTxId: string,
    reversalInput: CreateTransactionInput,
  ): Promise<Transaction> {
    const client = this.clientFactory.createForUser(ctx.accessToken);

    // 1. Marquer l'originale comme reversed (seule mutation permise par le trigger SQL)
    const { error: updateErr } = await client
      .from('transactions')
      .update({ status: 'reversed' })
      .eq('organization_id', organizationId)
      .eq('id', originalTxId)
      .eq('status', 'validated');

    if (updateErr) {
      throw new DomainError('UNPROCESSABLE_ENTITY', updateErr.message);
    }

    // 2. Insérer l'écriture inverse liée
    return this.createTransaction(ctx, reversalInput);
  }

  async listTransfers(
    ctx: UserRequestContext,
    organizationId: string,
    fiscalYearId?: string,
  ): Promise<Transfer[]> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    let query = client
      .from('transfers')
      .select('*')
      .eq('organization_id', organizationId)
      .is('deleted_at', null)
      .order('transfer_date', { ascending: false });
    if (fiscalYearId) {
      query = query.eq('fiscal_year_id', fiscalYearId);
    }
    const { data, error } = await query.returns<TransferRow[]>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return (data ?? []).map((r) => this.mapTransfer(r));
  }

  async createTransfer(
    ctx: UserRequestContext,
    input: CreateTransferInput,
  ): Promise<Transfer> {
    const outTx = await this.createTransaction(ctx, {
      id: input.outTransactionId,
      organizationId: input.organizationId,
      fiscalYearId: input.fiscalYearId,
      entryDate: input.transferDate,
      label: `Transfert sortant : ${input.label}`,
      paymentSupportId: input.fromSupportId,
      direction: 'out',
      accountId: input.transferAccountId,
      amountXof: input.amountXof,
      transferId: input.id,
    });

    const inTx = await this.createTransaction(ctx, {
      id: input.inTransactionId,
      organizationId: input.organizationId,
      fiscalYearId: input.fiscalYearId,
      entryDate: input.transferDate,
      label: `Transfert entrant : ${input.label}`,
      paymentSupportId: input.toSupportId,
      direction: 'in',
      accountId: input.transferAccountId,
      amountXof: input.amountXof,
      transferId: input.id,
    });

    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('transfers')
      .insert({
        id: input.id,
        organization_id: input.organizationId,
        fiscal_year_id: input.fiscalYearId,
        transfer_date: input.transferDate,
        from_support_id: input.fromSupportId,
        to_support_id: input.toSupportId,
        amount_xof: input.amountXof,
        label: input.label,
        out_transaction_id: outTx.id,
        in_transaction_id: inTx.id,
        created_by: ctx.userId,
      })
      .select('*')
      .single<TransferRow>();

    if (error || !data) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        error?.message ?? 'Impossible d’enregistrer le transfert.',
      );
    }
    return this.mapTransfer(data);
  }

  // --- Inventories ---

  async findInventory(
    ctx: UserRequestContext,
    organizationId: string,
    fiscalYearId: string,
  ): Promise<Inventory | null> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('inventories')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('fiscal_year_id', fiscalYearId)
      .is('deleted_at', null)
      .maybeSingle<InventoryRow>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return data ? this.mapInventory(data) : null;
  }

  async upsertInventory(
    ctx: UserRequestContext,
    input: UpsertInventoryInput,
  ): Promise<Inventory> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('inventories')
      .upsert(
        {
          id: input.id,
          organization_id: input.organizationId,
          fiscal_year_id: input.fiscalYearId,
          inventory_date: input.inventoryDate,
          closing_stock_xof: input.closingStockXof,
          closing_receivables_xof: input.closingReceivablesXof,
          closing_payables_xof: input.closingPayablesXof,
          closing_equipment_xof: input.closingEquipmentXof,
          depreciation_xof: input.depreciationXof,
          closing_loans_xof: input.closingLoansXof,
          notes: input.notes ?? null,
        },
        { onConflict: 'organization_id,fiscal_year_id' },
      )
      .select('*')
      .single<InventoryRow>();
    if (error || !data) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        error?.message ?? 'Impossible d’enregistrer l’inventaire.',
      );
    }
    return this.mapInventory(data);
  }

  // --- Mappers ---

  private mapAccount(r: AccountRow): Account {
    return {
      id: r.id,
      organizationId: r.organization_id,
      smtCode: r.smt_code,
      label: r.label,
      nature: r.nature,
      templateId: r.template_id,
      isActive: r.is_active,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      version: r.version,
      deletedAt: r.deleted_at,
    };
  }

  private mapSupport(r: PaymentSupportRow): PaymentSupport {
    return {
      id: r.id,
      organizationId: r.organization_id,
      name: r.name,
      type: r.type,
      allowNegative: r.allow_negative,
      isActive: r.is_active,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      version: r.version,
      deletedAt: r.deleted_at,
    };
  }

  private mapFiscalYear(r: FiscalYearRow): FiscalYear {
    return {
      id: r.id,
      organizationId: r.organization_id,
      label: r.label,
      startDate: r.start_date,
      endDate: r.end_date,
      status: r.status,
      closedAt: r.closed_at,
      closedBy: r.closed_by,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      version: r.version,
      deletedAt: r.deleted_at,
    };
  }

  private mapOpeningBalance(r: OpeningBalanceRow): OpeningBalance {
    return {
      id: r.id,
      organizationId: r.organization_id,
      fiscalYearId: r.fiscal_year_id,
      openingCapitalXof: Number(r.opening_capital_xof),
      openingCashBySupport: r.opening_cash_by_support ?? {},
      openingStockXof: Number(r.opening_stock_xof),
      openingReceivablesXof: Number(r.opening_receivables_xof),
      openingPayablesXof: Number(r.opening_payables_xof),
      openingEquipmentXof: Number(r.opening_equipment_xof),
      openingLoansXof: Number(r.opening_loans_xof),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      version: r.version,
      deletedAt: r.deleted_at,
    };
  }

  private mapTransaction(r: TransactionRow): Transaction {
    return {
      id: r.id,
      organizationId: r.organization_id,
      fiscalYearId: r.fiscal_year_id,
      entryDate: r.entry_date,
      serverRecordedAt: r.server_recorded_at,
      pieceNumber: r.piece_number,
      label: r.label,
      paymentSupportId: r.payment_support_id,
      direction: r.direction,
      accountId: r.account_id,
      amountXof: Number(r.amount_xof),
      status: r.status,
      reversalOfId: r.reversal_of_id,
      transferId: r.transfer_id,
      invoiceId: r.invoice_id,
      customerId: r.customer_id,
      supplierId: r.supplier_id,
      createdBy: r.created_by,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      version: r.version,
      deletedAt: r.deleted_at,
    };
  }

  private mapTransfer(r: TransferRow): Transfer {
    return {
      id: r.id,
      organizationId: r.organization_id,
      fiscalYearId: r.fiscal_year_id,
      transferDate: r.transfer_date,
      fromSupportId: r.from_support_id,
      toSupportId: r.to_support_id,
      amountXof: Number(r.amount_xof),
      label: r.label,
      outTransactionId: r.out_transaction_id,
      inTransactionId: r.in_transaction_id,
      createdBy: r.created_by,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      version: r.version,
      deletedAt: r.deleted_at,
    };
  }

  private mapInventory(r: InventoryRow): Inventory {
    return {
      id: r.id,
      organizationId: r.organization_id,
      fiscalYearId: r.fiscal_year_id,
      inventoryDate: r.inventory_date,
      closingStockXof: Number(r.closing_stock_xof),
      closingReceivablesXof: Number(r.closing_receivables_xof),
      closingPayablesXof: Number(r.closing_payables_xof),
      closingEquipmentXof: Number(r.closing_equipment_xof),
      depreciationXof: Number(r.depreciation_xof),
      closingLoansXof: Number(r.closing_loans_xof),
      notes: r.notes,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      version: r.version,
      deletedAt: r.deleted_at,
    };
  }
}
