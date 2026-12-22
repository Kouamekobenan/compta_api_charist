import { Injectable } from '@nestjs/common';
import type {
  CreateInvoiceInput,
  CreateOrderInput,
  InvoicingRepositoryPort,
  UpdateInvoiceFneStateInput,
} from '../../../application/ports/invoicing.repository.js';
import type { UserRequestContext } from '../../../application/ports/organization.repository.js';
import { DomainError } from '../../../domain/common/domain-error.js';
import type {
  FneExchangeLog,
  Invoice,
  InvoiceLine,
  Order,
  OrderLine,
} from '../../../domain/entities/commercial.entities.js';
import { SupabaseUserClientFactory } from '../supabase-clients.js';

interface OrderRow {
  id: string;
  organization_id: string;
  order_number: string | null;
  customer_id: string | null;
  order_date: string;
  status: Order['status'];
  total_xof: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
  version: number;
  deleted_at: string | null;
}

interface InvoiceRow {
  id: string;
  organization_id: string;
  client_temp_number: string | null;
  invoice_number: string | null;
  order_id: string | null;
  customer_id: string | null;
  issue_date: string;
  due_date: string | null;
  total_xof: number;
  paid_xof: number;
  status: Invoice['status'];
  fne_status: Invoice['fneStatus'];
  fne_reference: string | null;
  fne_qr_payload: string | null;
  fne_certified_at: string | null;
  fne_last_error: string | null;
  fne_retry_count: number;
  fne_next_retry_at: string | null;
  created_at: string;
  updated_at: string;
  version: number;
  deleted_at: string | null;
}

interface LineRow {
  id: string;
  organization_id: string;
  order_id?: string;
  invoice_id?: string;
  product_id: string | null;
  label: string;
  quantity: number;
  unit_price_xof: number;
  line_total_xof: number;
}

interface FneLogRow {
  id: string;
  organization_id: string;
  invoice_id: string;
  attempt_number: number;
  request_payload: Record<string, unknown>;
  response_payload: Record<string, unknown> | null;
  http_status: number | null;
  status: string;
  created_at: string;
}

@Injectable()
export class SupabaseInvoicingRepository implements InvoicingRepositoryPort {
  constructor(private readonly clientFactory: SupabaseUserClientFactory) {}

  async listOrders(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<Order[]> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('orders')
      .select('*')
      .eq('organization_id', organizationId)
      .is('deleted_at', null)
      .order('order_date', { ascending: false })
      .returns<OrderRow[]>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return (data ?? []).map((r) => this.mapOrder(r));
  }

  async createOrder(
    ctx: UserRequestContext,
    input: CreateOrderInput,
  ): Promise<Order> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data: orderRow, error } = await client
      .from('orders')
      .insert({
        id: input.id,
        organization_id: input.organizationId,
        order_number: input.orderNumber ?? null,
        customer_id: input.customerId ?? null,
        order_date: input.orderDate,
        total_xof: input.totalXof,
        notes: input.notes ?? null,
      })
      .select('*')
      .single<OrderRow>();
    if (error || !orderRow) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        error?.message ?? 'Impossible de créer la commande.',
      );
    }

    const { data: lineRows, error: linesErr } = await client
      .from('order_lines')
      .insert(
        input.lines.map((l) => ({
          id: l.id,
          organization_id: input.organizationId,
          order_id: orderRow.id,
          product_id: l.productId ?? null,
          label: l.label,
          quantity: l.quantity,
          unit_price_xof: l.unitPriceXof,
          line_total_xof: l.lineTotalXof,
        })),
      )
      .select('*')
      .returns<LineRow[]>();

    if (linesErr) {
      throw new DomainError('UNPROCESSABLE_ENTITY', linesErr.message);
    }

    return {
      ...this.mapOrder(orderRow),
      lines: (lineRows ?? []).map((l) => this.mapOrderLine(l, orderRow.id)),
    };
  }

  async listInvoices(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<Invoice[]> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('invoices')
      .select('*')
      .eq('organization_id', organizationId)
      .is('deleted_at', null)
      .order('issue_date', { ascending: false })
      .returns<InvoiceRow[]>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return (data ?? []).map((r) => this.mapInvoice(r));
  }

  async findInvoiceById(
    ctx: UserRequestContext,
    organizationId: string,
    invoiceId: string,
  ): Promise<Invoice | null> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('invoices')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('id', invoiceId)
      .is('deleted_at', null)
      .maybeSingle<InvoiceRow>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    if (!data) return null;

    const { data: lines } = await client
      .from('invoice_lines')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('invoice_id', invoiceId)
      .is('deleted_at', null)
      .returns<LineRow[]>();

    return {
      ...this.mapInvoice(data),
      lines: (lines ?? []).map((l) => this.mapInvoiceLine(l, data.id)),
    };
  }

  async createInvoice(
    ctx: UserRequestContext,
    input: CreateInvoiceInput,
  ): Promise<Invoice> {
    const client = this.clientFactory.createForUser(ctx.accessToken);

    // Alloue un numéro définitif si absent
    let invoiceNumber = input.invoiceNumber ?? null;
    if (!invoiceNumber) {
      const year = Number.parseInt(input.issueDate.slice(0, 4), 10) || new Date().getUTCFullYear();
      const { data: allocated } = await client.rpc('allocate_invoice_number', {
        p_org_id: input.organizationId,
        p_year: year,
      });
      if (typeof allocated === 'string') {
        invoiceNumber = allocated;
      }
    }

    const { data: invRow, error } = await client
      .from('invoices')
      .insert({
        id: input.id,
        organization_id: input.organizationId,
        client_temp_number: input.clientTempNumber ?? null,
        invoice_number: invoiceNumber,
        order_id: input.orderId ?? null,
        customer_id: input.customerId ?? null,
        issue_date: input.issueDate,
        due_date: input.dueDate ?? null,
        total_xof: input.totalXof,
      })
      .select('*')
      .single<InvoiceRow>();

    if (error || !invRow) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        error?.message ?? 'Impossible de créer la facture.',
      );
    }

    const { data: lineRows, error: linesErr } = await client
      .from('invoice_lines')
      .insert(
        input.lines.map((l) => ({
          id: l.id,
          organization_id: input.organizationId,
          invoice_id: invRow.id,
          product_id: l.productId ?? null,
          label: l.label,
          quantity: l.quantity,
          unit_price_xof: l.unitPriceXof,
          line_total_xof: l.lineTotalXof,
        })),
      )
      .select('*')
      .returns<LineRow[]>();

    if (linesErr) {
      throw new DomainError('UNPROCESSABLE_ENTITY', linesErr.message);
    }

    return {
      ...this.mapInvoice(invRow),
      lines: (lineRows ?? []).map((l) => this.mapInvoiceLine(l, invRow.id)),
    };
  }

  async updateInvoiceFneState(
    ctx: UserRequestContext,
    organizationId: string,
    invoiceId: string,
    state: UpdateInvoiceFneStateInput,
  ): Promise<Invoice> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('invoices')
      .update({
        fne_status: state.fneStatus,
        ...(state.fneReference !== undefined
          ? { fne_reference: state.fneReference }
          : {}),
        ...(state.fneQrPayload !== undefined
          ? { fne_qr_payload: state.fneQrPayload }
          : {}),
        ...(state.fneCertifiedAt !== undefined
          ? { fne_certified_at: state.fneCertifiedAt }
          : {}),
        fne_last_error: state.fneLastError ?? null,
        fne_retry_count: state.fneRetryCount,
        fne_next_retry_at: state.fneNextRetryAt ?? null,
      })
      .eq('organization_id', organizationId)
      .eq('id', invoiceId)
      .select('*')
      .single<InvoiceRow>();

    if (error || !data) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        error?.message ?? 'Impossible de mettre à jour le statut FNE.',
      );
    }
    return this.mapInvoice(data);
  }

  async recordFneExchangeLog(
    ctx: UserRequestContext,
    log: Omit<FneExchangeLog, 'id' | 'createdAt'>,
  ): Promise<FneExchangeLog> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('fne_exchange_logs')
      .insert({
        organization_id: log.organizationId,
        invoice_id: log.invoiceId,
        attempt_number: log.attemptNumber,
        request_payload: log.requestPayload,
        response_payload: log.responsePayload,
        http_status: log.httpStatus,
        status: log.status,
      })
      .select('*')
      .single<FneLogRow>();

    if (error || !data) {
      throw new DomainError('EXTERNAL_SERVICE_ERROR', error?.message ?? 'Erreur journal FNE.');
    }
    return this.mapFneLog(data);
  }

  async listFneExchangeLogs(
    ctx: UserRequestContext,
    organizationId: string,
    invoiceId: string,
  ): Promise<FneExchangeLog[]> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('fne_exchange_logs')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('invoice_id', invoiceId)
      .order('created_at', { ascending: false })
      .returns<FneLogRow[]>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return (data ?? []).map((r) => this.mapFneLog(r));
  }

  private mapOrder(r: OrderRow): Order {
    return {
      id: r.id,
      organizationId: r.organization_id,
      orderNumber: r.order_number,
      customerId: r.customer_id,
      orderDate: r.order_date,
      status: r.status,
      totalXof: Number(r.total_xof),
      notes: r.notes,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      version: r.version,
      deletedAt: r.deleted_at,
    };
  }

  private mapOrderLine(r: LineRow, orderId: string): OrderLine {
    return {
      id: r.id,
      organizationId: r.organization_id,
      orderId,
      productId: r.product_id,
      label: r.label,
      quantity: Number(r.quantity),
      unitPriceXof: Number(r.unit_price_xof),
      lineTotalXof: Number(r.line_total_xof),
    };
  }

  private mapInvoice(r: InvoiceRow): Invoice {
    return {
      id: r.id,
      organizationId: r.organization_id,
      clientTempNumber: r.client_temp_number,
      invoiceNumber: r.invoice_number,
      orderId: r.order_id,
      customerId: r.customer_id,
      issueDate: r.issue_date,
      dueDate: r.due_date,
      totalXof: Number(r.total_xof),
      paidXof: Number(r.paid_xof),
      status: r.status,
      fneStatus: r.fne_status,
      fneReference: r.fne_reference,
      fneQrPayload: r.fne_qr_payload,
      fneCertifiedAt: r.fne_certified_at,
      fneLastError: r.fne_last_error,
      fneRetryCount: r.fne_retry_count,
      fneNextRetryAt: r.fne_next_retry_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      version: r.version,
      deletedAt: r.deleted_at,
    };
  }

  private mapInvoiceLine(r: LineRow, invoiceId: string): InvoiceLine {
    return {
      id: r.id,
      organizationId: r.organization_id,
      invoiceId,
      productId: r.product_id,
      label: r.label,
      quantity: Number(r.quantity),
      unitPriceXof: Number(r.unit_price_xof),
      lineTotalXof: Number(r.line_total_xof),
    };
  }

  private mapFneLog(r: FneLogRow): FneExchangeLog {
    return {
      id: r.id,
      organizationId: r.organization_id,
      invoiceId: r.invoice_id,
      attemptNumber: r.attempt_number,
      requestPayload: r.request_payload,
      responsePayload: r.response_payload,
      httpStatus: r.http_status,
      status: r.status,
      createdAt: r.created_at,
    };
  }
}
