import type {
  Account,
  PaymentSupport,
} from '../../domain/entities/core.entities.js';
import type {
  FiscalYear,
  Inventory,
  LedgerTransactionForCalc,
  OpeningBalance,
  Transaction,
  TransactionDirection,
  Transfer,
} from '../../domain/entities/ledger.entities.js';
import type {
  AccountNature,
  PaymentSupportType,
} from '../../domain/value-objects/enums.js';
import type { UserRequestContext } from './organization.repository.js';

export interface CreateAccountInput {
  id: string;
  organizationId: string;
  smtCode: string;
  label: string;
  nature: AccountNature;
}

export interface CreatePaymentSupportInput {
  id: string;
  organizationId: string;
  name: string;
  type: PaymentSupportType;
  allowNegative: boolean;
}

export interface UpdatePaymentSupportInput {
  name?: string;
  allowNegative?: boolean;
  isActive?: boolean;
}

export interface CreateFiscalYearInput {
  id: string;
  organizationId: string;
  label: string;
  startDate: string;
  endDate: string;
}

export interface UpsertOpeningBalanceInput {
  id: string;
  organizationId: string;
  fiscalYearId: string;
  openingCapitalXof: number;
  openingCashBySupport: Record<string, number>;
  openingStockXof: number;
  openingReceivablesXof: number;
  openingPayablesXof: number;
  openingEquipmentXof: number;
  openingLoansXof: number;
}

export interface CreateTransactionInput {
  id: string;
  organizationId: string;
  fiscalYearId: string;
  entryDate: string;
  pieceNumber?: string | null;
  label: string;
  paymentSupportId: string;
  direction: TransactionDirection;
  accountId: string;
  amountXof: number;
  reversalOfId?: string | null;
  transferId?: string | null;
  invoiceId?: string | null;
  customerId?: string | null;
  supplierId?: string | null;
}

export interface ListTransactionsFilter {
  fiscalYearId?: string;
  paymentSupportId?: string;
  accountId?: string;
  direction?: TransactionDirection;
  fromDate?: string;
  toDate?: string;
}

export interface CreateTransferInput {
  id: string;
  organizationId: string;
  fiscalYearId: string;
  transferDate: string;
  fromSupportId: string;
  toSupportId: string;
  amountXof: number;
  label: string;
  outTransactionId: string;
  inTransactionId: string;
  transferAccountId: string;
}

export interface UpsertInventoryInput {
  id: string;
  organizationId: string;
  fiscalYearId: string;
  inventoryDate: string;
  closingStockXof: number;
  closingReceivablesXof: number;
  closingPayablesXof: number;
  closingEquipmentXof: number;
  depreciationXof: number;
  closingLoansXof: number;
  notes?: string | null;
}

export interface LedgerRepositoryPort {
  // Accounts
  listAccounts(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<Account[]>;
  findAccountById(
    ctx: UserRequestContext,
    organizationId: string,
    accountId: string,
  ): Promise<Account | null>;
  createAccount(
    ctx: UserRequestContext,
    input: CreateAccountInput,
  ): Promise<Account>;

  // Payment supports
  listPaymentSupports(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<PaymentSupport[]>;
  findPaymentSupportById(
    ctx: UserRequestContext,
    organizationId: string,
    supportId: string,
  ): Promise<PaymentSupport | null>;
  createPaymentSupport(
    ctx: UserRequestContext,
    input: CreatePaymentSupportInput,
  ): Promise<PaymentSupport>;
  updatePaymentSupport(
    ctx: UserRequestContext,
    organizationId: string,
    supportId: string,
    patch: UpdatePaymentSupportInput,
  ): Promise<PaymentSupport>;
  countTransactionsForSupport(
    ctx: UserRequestContext,
    organizationId: string,
    supportId: string,
  ): Promise<number>;
  softDeletePaymentSupport(
    ctx: UserRequestContext,
    organizationId: string,
    supportId: string,
  ): Promise<void>;

  // Fiscal years & opening balances
  listFiscalYears(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<FiscalYear[]>;
  findFiscalYearById(
    ctx: UserRequestContext,
    organizationId: string,
    fiscalYearId: string,
  ): Promise<FiscalYear | null>;
  createFiscalYear(
    ctx: UserRequestContext,
    input: CreateFiscalYearInput,
  ): Promise<FiscalYear>;
  closeFiscalYear(
    ctx: UserRequestContext,
    organizationId: string,
    fiscalYearId: string,
  ): Promise<FiscalYear>;
  findOpeningBalance(
    ctx: UserRequestContext,
    organizationId: string,
    fiscalYearId: string,
  ): Promise<OpeningBalance | null>;
  upsertOpeningBalance(
    ctx: UserRequestContext,
    input: UpsertOpeningBalanceInput,
  ): Promise<OpeningBalance>;

  // Transactions & transfers
  listTransactions(
    ctx: UserRequestContext,
    organizationId: string,
    filter?: ListTransactionsFilter,
  ): Promise<Transaction[]>;
  listTransactionsForCalculation(
    ctx: UserRequestContext,
    organizationId: string,
    fiscalYearId: string,
  ): Promise<LedgerTransactionForCalc[]>;
  findTransactionById(
    ctx: UserRequestContext,
    organizationId: string,
    transactionId: string,
  ): Promise<Transaction | null>;
  getSupportCurrentBalanceXof(
    ctx: UserRequestContext,
    organizationId: string,
    fiscalYearId: string,
    supportId: string,
  ): Promise<number>;
  createTransaction(
    ctx: UserRequestContext,
    input: CreateTransactionInput,
  ): Promise<Transaction>;
  reverseTransaction(
    ctx: UserRequestContext,
    organizationId: string,
    originalTxId: string,
    reversalInput: CreateTransactionInput,
  ): Promise<Transaction>;
  listTransfers(
    ctx: UserRequestContext,
    organizationId: string,
    fiscalYearId?: string,
  ): Promise<Transfer[]>;
  createTransfer(
    ctx: UserRequestContext,
    input: CreateTransferInput,
  ): Promise<Transfer>;

  // Inventories
  findInventory(
    ctx: UserRequestContext,
    organizationId: string,
    fiscalYearId: string,
  ): Promise<Inventory | null>;
  upsertInventory(
    ctx: UserRequestContext,
    input: UpsertInventoryInput,
  ): Promise<Inventory>;
}

export const LEDGER_REPOSITORY_PORT = Symbol('LEDGER_REPOSITORY_PORT');
