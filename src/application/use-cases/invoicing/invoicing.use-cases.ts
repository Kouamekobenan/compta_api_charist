import { DomainError } from '../../../domain/common/domain-error.js';
import { MoneyXof } from '../../../domain/common/money-xof.js';
import { assertValidUuid } from '../../../domain/common/uuid.js';
import type {
  FneExchangeLog,
  Invoice,
  Order,
} from '../../../domain/entities/commercial.entities.js';
import type { EmailOutboxRepositoryPort } from '../../ports/audit-and-email.ports.js';
import type { CertificationFacturePort } from '../../ports/fne-certification.port.js';
import type {
  CreateInvoiceInput,
  CreateLineInput,
  CreateOrderInput,
  InvoicingRepositoryPort,
} from '../../ports/invoicing.repository.js';
import type { UserRequestContext } from '../../ports/organization.repository.js';

const MAX_FNE_RETRIES = 5;

export interface FneStatusReport {
  invoice: Invoice;
  exchangeLogs: FneExchangeLog[];
}

export class InvoicingUseCases {
  constructor(
    private readonly invoicingRepo: InvoicingRepositoryPort,
    private readonly fnePort: CertificationFacturePort,
    private readonly emailOutboxRepo: EmailOutboxRepositoryPort,
  ) {}

  listOrders(ctx: UserRequestContext, orgId: string): Promise<Order[]> {
    return this.invoicingRepo.listOrders(
      ctx,
      assertValidUuid(orgId, 'organizationId'),
    );
  }

  createOrder(
    ctx: UserRequestContext,
    input: Omit<CreateOrderInput, 'totalXof'>,
  ): Promise<Order> {
    const validatedLines = this.validateLines(input.lines);
    const totalXof = validatedLines.reduce((sum, l) => sum + l.lineTotalXof, 0);

    return this.invoicingRepo.createOrder(ctx, {
      ...input,
      id: assertValidUuid(input.id, 'id'),
      organizationId: assertValidUuid(input.organizationId, 'organizationId'),
      totalXof,
      lines: validatedLines,
    });
  }

  listInvoices(ctx: UserRequestContext, orgId: string): Promise<Invoice[]> {
    return this.invoicingRepo.listInvoices(
      ctx,
      assertValidUuid(orgId, 'organizationId'),
    );
  }

  async createInvoice(
    ctx: UserRequestContext,
    input: Omit<CreateInvoiceInput, 'totalXof'> & { customerEmail?: string },
  ): Promise<Invoice> {
    const validatedLines = this.validateLines(input.lines);
    const totalXof = validatedLines.reduce((sum, l) => sum + l.lineTotalXof, 0);

    const invoice = await this.invoicingRepo.createInvoice(ctx, {
      id: assertValidUuid(input.id, 'id'),
      organizationId: assertValidUuid(input.organizationId, 'organizationId'),
      clientTempNumber: input.clientTempNumber ?? null,
      invoiceNumber: input.invoiceNumber ?? null,
      orderId: input.orderId ?? null,
      customerId: input.customerId ?? null,
      issueDate: input.issueDate,
      dueDate: input.dueDate ?? null,
      totalXof,
      lines: validatedLines,
    });

    if (input.customerEmail) {
      await this.emailOutboxRepo.enqueue({
        organizationId: invoice.organizationId,
        toEmail: input.customerEmail,
        templateKey: 'facture',
        payload: {
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber ?? invoice.clientTempNumber,
          totalXof: invoice.totalXof,
        },
      });
    }

    return invoice;
  }

  /**
   * Soumet une facture au port « CertificationFacture » (FNE/RNE DGI ivoirienne).
   * Gère les états : provisional -> certifying -> certified | rejected
   * et planifie une reprise automatique exponentielle en cas d'erreur transitoire.
   */
  async certifyInvoiceFne(
    ctx: UserRequestContext,
    organizationId: string,
    invoiceId: string,
  ): Promise<FneStatusReport> {
    const orgId = assertValidUuid(organizationId, 'organizationId');
    const invId = assertValidUuid(invoiceId, 'invoiceId');

    const invoice = await this.invoicingRepo.findInvoiceById(ctx, orgId, invId);
    if (!invoice) {
      throw new DomainError('NOT_FOUND', 'Facture introuvable.');
    }
    if (invoice.fneStatus === 'certified') {
      throw new DomainError(
        'CONFLICT',
        'Cette facture est déjà certifiée FNE.',
      );
    }

    const attemptNumber = invoice.fneRetryCount + 1;

    // 1. Passer en état 'certifying'
    await this.invoicingRepo.updateInvoiceFneState(ctx, orgId, invId, {
      fneStatus: 'certifying',
      fneRetryCount: attemptNumber,
      fneLastError: null,
      fneNextRetryAt: null,
    });

    const requestPayload = {
      organizationId: orgId,
      invoiceId: invId,
      invoiceNumber:
        invoice.invoiceNumber ?? invoice.clientTempNumber ?? invoice.id,
      issueDate: invoice.issueDate,
      totalXof: invoice.totalXof,
      lines: (invoice.lines ?? []).map((l) => ({
        label: l.label,
        quantity: l.quantity,
        unitPriceXof: l.unitPriceXof,
        lineTotalXof: l.lineTotalXof,
      })),
    };

    // 2. Appel au port CertificationFacture (simulateur ou connecteur DGI réel)
    const fneResult = await this.fnePort.certify(requestPayload);

    // 3. Journaliser l'échange dans fne_exchange_logs
    await this.invoicingRepo.recordFneExchangeLog(ctx, {
      organizationId: orgId,
      invoiceId: invId,
      attemptNumber,
      requestPayload,
      responsePayload: fneResult.rawResponse,
      httpStatus: fneResult.httpStatus,
      status: fneResult.outcome,
    });

    // 4. Mettre à jour l'état final ou planifier une reprise automatique
    let updated: Invoice;
    if (fneResult.outcome === 'certified') {
      updated = await this.invoicingRepo.updateInvoiceFneState(
        ctx,
        orgId,
        invId,
        {
          fneStatus: 'certified',
          fneReference: fneResult.fneReference ?? null,
          fneQrPayload: fneResult.fneQrPayload ?? null,
          fneCertifiedAt: new Date().toISOString(),
          fneLastError: null,
          fneRetryCount: attemptNumber,
          fneNextRetryAt: null,
        },
      );
    } else if (
      fneResult.outcome === 'transient_error' &&
      attemptNumber < MAX_FNE_RETRIES
    ) {
      // Backoff exponentiel : 2^attempt minutes
      const backoffMs = Math.pow(2, attemptNumber) * 60_000;
      const nextRetryAt = new Date(Date.now() + backoffMs).toISOString();
      updated = await this.invoicingRepo.updateInvoiceFneState(
        ctx,
        orgId,
        invId,
        {
          fneStatus: 'certifying',
          fneLastError: fneResult.errorMessage ?? 'Erreur temporaire FNE',
          fneRetryCount: attemptNumber,
          fneNextRetryAt: nextRetryAt,
        },
      );
    } else {
      updated = await this.invoicingRepo.updateInvoiceFneState(
        ctx,
        orgId,
        invId,
        {
          fneStatus: 'rejected',
          fneLastError: fneResult.errorMessage ?? 'Facture rejetée par la FNE',
          fneRetryCount: attemptNumber,
          fneNextRetryAt: null,
        },
      );
    }

    const exchangeLogs = await this.invoicingRepo.listFneExchangeLogs(
      ctx,
      orgId,
      invId,
    );

    return { invoice: updated, exchangeLogs };
  }

  async getFneStatus(
    ctx: UserRequestContext,
    organizationId: string,
    invoiceId: string,
  ): Promise<FneStatusReport> {
    const orgId = assertValidUuid(organizationId, 'organizationId');
    const invId = assertValidUuid(invoiceId, 'invoiceId');

    const invoice = await this.invoicingRepo.findInvoiceById(ctx, orgId, invId);
    if (!invoice) {
      throw new DomainError('NOT_FOUND', 'Facture introuvable.');
    }
    const exchangeLogs = await this.invoicingRepo.listFneExchangeLogs(
      ctx,
      orgId,
      invId,
    );
    return { invoice, exchangeLogs };
  }

  private validateLines(lines: CreateLineInput[]): CreateLineInput[] {
    if (!Array.isArray(lines) || lines.length === 0) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Au moins une ligne est requise.',
      );
    }
    return lines.map((line) => {
      const id = assertValidUuid(line.id, 'line.id');
      MoneyXof.nonNegative(line.unitPriceXof);
      if (line.quantity <= 0) {
        throw new DomainError(
          'VALIDATION_ERROR',
          'La quantité d’une ligne doit être strictement positive.',
        );
      }
      const computedTotal = Math.round(line.quantity * line.unitPriceXof);
      MoneyXof.nonNegative(computedTotal);
      return {
        ...line,
        id,
        label: line.label.trim(),
        lineTotalXof: computedTotal,
      };
    });
  }
}
