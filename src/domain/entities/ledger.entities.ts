import type {
  AccountNature,
  PaymentSupportType,
} from '../value-objects/enums.js';

export type FiscalYearStatus = 'open' | 'closed';
export type TransactionDirection = 'in' | 'out';
export type TransactionStatus = 'validated' | 'reversed';

export interface FiscalYear {
  id: string;
  organizationId: string;
  label: string;
  startDate: string;
  endDate: string;
  status: FiscalYearStatus;
  closedAt: string | null;
  closedBy: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
  deletedAt: string | null;
}

export interface OpeningBalance {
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
  createdAt: string;
  updatedAt: string;
  version: number;
  deletedAt: string | null;
}

export interface Transaction {
  id: string;
  organizationId: string;
  fiscalYearId: string;
  entryDate: string;
  serverRecordedAt: string;
  pieceNumber: string | null;
  label: string;
  paymentSupportId: string;
  direction: TransactionDirection;
  accountId: string;
  amountXof: number;
  status: TransactionStatus;
  reversalOfId: string | null;
  transferId: string | null;
  invoiceId: string | null;
  customerId: string | null;
  supplierId: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
  deletedAt: string | null;
}

export interface Transfer {
  id: string;
  organizationId: string;
  fiscalYearId: string;
  transferDate: string;
  fromSupportId: string;
  toSupportId: string;
  amountXof: number;
  label: string;
  outTransactionId: string | null;
  inTransactionId: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
  deletedAt: string | null;
}

export interface Inventory {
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
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
  deletedAt: string | null;
}

export interface LedgerTransactionForCalc {
  id: string;
  paymentSupportId: string;
  direction: TransactionDirection;
  amountXof: number;
  accountNature: AccountNature;
  smtCode: string;
  entryDate?: string;
  accountLabel?: string;
}

export interface SupportForCalc {
  id: string;
  name: string;
  type: PaymentSupportType;
  allowNegative: boolean;
}
