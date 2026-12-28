import type { UserRequestContext } from './organization.repository.js';

export const MAX_SYNC_BATCH_SIZE = 100;
export const MAX_SYNC_PULL_LIMIT = 500;

export const SYNCABLE_ENTITY_TYPES = [
  'accounts',
  'payment_supports',
  'fiscal_years',
  'opening_balances',
  'transactions',
  'transfers',
  'inventories',
  'planned_expenses',
  'products',
  'stock_movements',
  'customers',
  'suppliers',
  'orders',
  'order_lines',
  'invoices',
  'invoice_lines',
  'attachments',
] as const;

export type SyncableEntityType = (typeof SYNCABLE_ENTITY_TYPES)[number];
export type SyncAction = 'create' | 'update' | 'delete';

export interface SyncOperationInput {
  operationId: string;
  entityType: SyncableEntityType;
  entityId: string;
  action: SyncAction;
  baseVersion?: number;
  payload: Record<string, unknown>;
}

export interface SyncOperationResult {
  operationId: string;
  entityType: SyncableEntityType;
  entityId: string;
  status: 'applied' | 'conflict' | 'rejected';
  idempotentReplay: boolean;
  serverVersion?: number;
  assignedInvoiceNumber?: string;
  serverRecord?: Record<string, unknown>;
  errorMessage?: string;
}

export interface SyncPushResponse {
  serverTime: string;
  results: SyncOperationResult[];
}

export interface SyncPullChange {
  entityType: SyncableEntityType;
  entityId: string;
  version: number;
  updatedAt: string;
  deletedAt: string | null;
  record: Record<string, unknown>;
}

export interface SyncPullResponse {
  serverTime: string;
  nextCursor: string;
  hasMore: boolean;
  changes: SyncPullChange[];
}

export interface StoredSyncOperation {
  operationId: string;
  status: 'applied' | 'conflict' | 'rejected';
  responsePayload: Record<string, unknown>;
}

export interface SyncRepositoryPort {
  findProcessedOperation(
    ctx: UserRequestContext,
    organizationId: string,
    operationId: string,
  ): Promise<StoredSyncOperation | null>;

  findEntitySnapshot(
    ctx: UserRequestContext,
    organizationId: string,
    entityType: SyncableEntityType,
    entityId: string,
  ): Promise<Record<string, unknown> | null>;

  allocateInvoiceNumber(
    ctx: UserRequestContext,
    organizationId: string,
    year: number,
  ): Promise<string>;

  applyEntityOperation(
    ctx: UserRequestContext,
    organizationId: string,
    operation: SyncOperationInput,
    assignedInvoiceNumber?: string,
  ): Promise<Record<string, unknown>>;

  recordProcessedOperation(
    ctx: UserRequestContext,
    organizationId: string,
    operation: SyncOperationInput,
    result: SyncOperationResult,
  ): Promise<void>;

  pullChangesSince(
    ctx: UserRequestContext,
    organizationId: string,
    cursorIso: string,
    limit: number,
  ): Promise<{ changes: SyncPullChange[]; hasMore: boolean }>;
}

export const SYNC_REPOSITORY_PORT = Symbol('SYNC_REPOSITORY_PORT');
