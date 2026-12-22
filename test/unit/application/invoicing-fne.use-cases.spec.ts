import { describe, expect, it, vi } from 'vitest';
import type { EmailOutboxRepositoryPort } from '../../../src/application/ports/audit-and-email.ports.js';
import type { CertificationFacturePort } from '../../../src/application/ports/fne-certification.port.js';
import type {
  InvoicingRepositoryPort,
  UpdateInvoiceFneStateInput,
} from '../../../src/application/ports/invoicing.repository.js';
import type { UserRequestContext } from '../../../src/application/ports/organization.repository.js';
import { InvoicingUseCases } from '../../../src/application/use-cases/invoicing/invoicing.use-cases.js';
import type {
  FneExchangeLog,
  Invoice,
} from '../../../src/domain/entities/commercial.entities.js';
import { FneSimulatorAdapter } from '../../../src/infrastructure/fne/fne-simulator.adapter.js';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const INVOICE_ID = '77777777-7777-4777-8777-777777777771';
const CTX: UserRequestContext = {
  userId: '22222222-2222-4222-8222-222222222222',
  accessToken: 'jwt',
  email: 'owner@entreprise.ci',
};

function makeBaseInvoice(overrides?: Partial<Invoice>): Invoice {
  return {
    id: INVOICE_ID,
    organizationId: ORG_ID,
    clientTempNumber: 'TMP-001',
    invoiceNumber: 'FAC-2026-00001',
    orderId: null,
    customerId: null,
    issueDate: '2026-12-22',
    dueDate: '2027-01-22',
    totalXof: 30_000,
    paidXof: 0,
    status: 'issued',
    fneStatus: 'provisional',
    fneReference: null,
    fneQrPayload: null,
    fneCertifiedAt: null,
    fneLastError: null,
    fneRetryCount: 0,
    fneNextRetryAt: null,
    lines: [
      {
        id: '88888888-8888-4888-8888-888888888881',
        organizationId: ORG_ID,
        invoiceId: INVOICE_ID,
        productId: null,
        label: 'Sac de riz 25kg',
        quantity: 2,
        unitPriceXof: 15_000,
        lineTotalXof: 30_000,
      },
    ],
    createdAt: '2026-12-22T10:00:00Z',
    updatedAt: '2026-12-22T10:00:00Z',
    version: 1,
    deletedAt: null,
    ...overrides,
  };
}

function createHarness(fnePort: CertificationFacturePort, initial?: Partial<Invoice>) {
  let current = makeBaseInvoice(initial);
  const logs: FneExchangeLog[] = [];

  const emailEnqueueMock = vi.fn().mockResolvedValue(undefined);

  const repo = {
    findInvoiceById: vi.fn().mockImplementation(async () => current),
    updateInvoiceFneState: vi
      .fn()
      .mockImplementation(
        async (
          _ctx: UserRequestContext,
          _orgId: string,
          _invId: string,
          state: UpdateInvoiceFneStateInput,
        ) => {
          current = {
            ...current,
            fneStatus: state.fneStatus,
            fneReference: state.fneReference ?? current.fneReference,
            fneQrPayload: state.fneQrPayload ?? current.fneQrPayload,
            fneCertifiedAt: state.fneCertifiedAt ?? current.fneCertifiedAt,
            fneLastError: state.fneLastError ?? null,
            fneRetryCount: state.fneRetryCount,
            fneNextRetryAt: state.fneNextRetryAt ?? null,
          };
          return current;
        },
      ),
    recordFneExchangeLog: vi
      .fn()
      .mockImplementation(
        async (
          _ctx: UserRequestContext,
          log: Omit<FneExchangeLog, 'id' | 'createdAt'>,
        ) => {
          const entry: FneExchangeLog = {
            ...log,
            id: crypto.randomUUID(),
            createdAt: new Date().toISOString(),
          };
          logs.push(entry);
          return entry;
        },
      ),
    listFneExchangeLogs: vi.fn().mockImplementation(async () => logs),
  } as unknown as InvoicingRepositoryPort;

  const emailOutbox: EmailOutboxRepositoryPort = {
    enqueue: emailEnqueueMock,
  };

  return {
    useCases: new InvoicingUseCases(repo, fnePort, emailOutbox),
    logs,
  };
}

describe('InvoicingUseCases — Port CertificationFacture (FNE/RNE DGI)', () => {
  it('certifie une facture via le simulateur FNE et enregistre le journal des échanges', async () => {
    const { useCases } = createHarness(new FneSimulatorAdapter());

    const report = await useCases.certifyInvoiceFne(CTX, ORG_ID, INVOICE_ID);
    expect(report.invoice.fneStatus).toBe('certified');
    expect(report.invoice.fneReference).toMatch(/^SIM-FNE-CI-/);
    expect(report.invoice.fneQrPayload).toContain('TOTAL=30000');
    expect(report.exchangeLogs).toHaveLength(1);
    expect(report.exchangeLogs[0].status).toBe('certified');
  });

  it('planifie une reprise automatique en cas d’erreur temporaire DGI', async () => {
    const transientPort: CertificationFacturePort = {
      certify: vi.fn().mockResolvedValue({
        outcome: 'transient_error',
        httpStatus: 503,
        errorMessage: 'DGI indisponible temporairement',
        rawResponse: { error: 'SERVICE_UNAVAILABLE' },
      }),
    };

    const { useCases } = createHarness(transientPort);
    const report = await useCases.certifyInvoiceFne(CTX, ORG_ID, INVOICE_ID);

    expect(report.invoice.fneStatus).toBe('certifying');
    expect(report.invoice.fneRetryCount).toBe(1);
    expect(report.invoice.fneNextRetryAt).not.toBeNull();
    expect(report.exchangeLogs).toHaveLength(1);
  });

  it('passe la facture en état rejected si le simulateur FNE rejette la facture', async () => {
    const { useCases } = createHarness(new FneSimulatorAdapter(), {
      totalXof: 0,
    });

    const report = await useCases.certifyInvoiceFne(CTX, ORG_ID, INVOICE_ID);
    expect(report.invoice.fneStatus).toBe('rejected');
    expect(report.invoice.fneLastError).toContain('SIMULATOR_FNE');
  });
});
