import type {
  FneExchangeLog,
  FneStatus,
  Invoice,
  Order,
} from '../../domain/entities/commercial.entities.js';
import type { UserRequestContext } from './organization.repository.js';

export interface CreateLineInput {
  id: string;
  productId?: string | null;
  label: string;
  quantity: number;
  unitPriceXof: number;
  lineTotalXof: number;
}

export interface CreateOrderInput {
  id: string;
  organizationId: string;
  orderNumber?: string | null;
  customerId?: string | null;
  orderDate: string;
  totalXof: number;
  notes?: string | null;
  lines: CreateLineInput[];
}

export interface CreateInvoiceInput {
  id: string;
  organizationId: string;
  clientTempNumber?: string | null;
  invoiceNumber?: string | null;
  orderId?: string | null;
  customerId?: string | null;
  issueDate: string;
  dueDate?: string | null;
  totalXof: number;
  lines: CreateLineInput[];
}

export interface UpdateInvoiceFneStateInput {
  fneStatus: FneStatus;
  fneReference?: string | null;
  fneQrPayload?: string | null;
  fneCertifiedAt?: string | null;
  fneLastError?: string | null;
  fneRetryCount: number;
  fneNextRetryAt?: string | null;
}

export interface InvoicingRepositoryPort {
  listOrders(ctx: UserRequestContext, organizationId: string): Promise<Order[]>;
  createOrder(
    ctx: UserRequestContext,
    input: CreateOrderInput,
  ): Promise<Order>;

  listInvoices(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<Invoice[]>;
  findInvoiceById(
    ctx: UserRequestContext,
    organizationId: string,
    invoiceId: string,
  ): Promise<Invoice | null>;
  createInvoice(
    ctx: UserRequestContext,
    input: CreateInvoiceInput,
  ): Promise<Invoice>;
  updateInvoiceFneState(
    ctx: UserRequestContext,
    organizationId: string,
    invoiceId: string,
    state: UpdateInvoiceFneStateInput,
  ): Promise<Invoice>;
  recordFneExchangeLog(
    ctx: UserRequestContext,
    log: Omit<FneExchangeLog, 'id' | 'createdAt'>,
  ): Promise<FneExchangeLog>;
  listFneExchangeLogs(
    ctx: UserRequestContext,
    organizationId: string,
    invoiceId: string,
  ): Promise<FneExchangeLog[]>;
}

export const INVOICING_REPOSITORY_PORT = Symbol('INVOICING_REPOSITORY_PORT');
