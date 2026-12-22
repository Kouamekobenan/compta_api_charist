import { describe, expect, it, vi } from 'vitest';
import type { AuditLogRepositoryPort } from '../../../src/application/ports/audit-and-email.ports.js';
import type { LedgerRepositoryPort } from '../../../src/application/ports/ledger.repository.js';
import type { UserRequestContext } from '../../../src/application/ports/organization.repository.js';
import { ClosingAndExportUseCases } from '../../../src/application/use-cases/ledger/closing-and-export.use-cases.js';
import type {
  FiscalYear,
  Inventory,
  LedgerTransactionForCalc,
  OpeningBalance,
  Transaction,
} from '../../../src/domain/entities/ledger.entities.js';
import { SmtCalculationService } from '../../../src/domain/services/smt-calculation.service.js';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const FY_2026_ID = '22222222-2222-4222-8222-222222222226';
const FY_2027_ID = '22222222-2222-4222-8222-222222222227';
const OB_2027_ID = '33333333-3333-4333-8333-333333333327';
const CASH_ID = '44444444-4444-4444-8444-444444444441';

const CTX: UserRequestContext = {
  userId: '55555555-5555-4555-8555-555555555551',
  accessToken: 'jwt',
  email: 'comptable@entreprise.ci',
};

const OPEN_FY: FiscalYear = {
  id: FY_2026_ID,
  organizationId: ORG_ID,
  label: 'Exercice 2026',
  startDate: '2026-01-01',
  endDate: '2026-12-31',
  status: 'open',
  closedAt: null,
  closedBy: null,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  version: 1,
  deletedAt: null,
};

function createHarness(options: {
  transactions: LedgerTransactionForCalc[];
  inventory: Inventory | null;
}) {
  const closeFiscalYearMock = vi.fn().mockResolvedValue({
    ...OPEN_FY,
    status: 'closed' as const,
    closedAt: '2026-12-31T23:59:59Z',
    closedBy: CTX.userId,
  });

  const createFiscalYearMock = vi
    .fn()
    .mockImplementation(
      async (_ctx: UserRequestContext, input: { id: string; label: string; startDate: string; endDate: string }) => ({
        ...OPEN_FY,
        id: input.id,
        label: input.label,
        startDate: input.startDate,
        endDate: input.endDate,
        status: 'open' as const,
      }),
    );

  const upsertOpeningBalanceMock = vi
    .fn()
    .mockImplementation(
      async (_ctx: UserRequestContext, input: Omit<OpeningBalance, 'createdAt' | 'updatedAt' | 'version' | 'deletedAt'>) => ({
        ...input,
        createdAt: '2026-12-31T23:59:59Z',
        updatedAt: '2026-12-31T23:59:59Z',
        version: 1,
        deletedAt: null,
      }),
    );

  const auditRecordMock = vi.fn().mockResolvedValue(undefined);

  const sampleTx: Transaction[] = [
    {
      id: 'tx-1',
      organizationId: ORG_ID,
      fiscalYearId: FY_2026_ID,
      entryDate: '2026-06-01',
      serverRecordedAt: '2026-06-01T10:00:00Z',
      pieceNumber: 'P-001',
      label: 'Vente marchandises',
      paymentSupportId: CASH_ID,
      direction: 'in',
      accountId: 'acc-70',
      amountXof: 93_000,
      status: 'validated',
      reversalOfId: null,
      transferId: null,
      invoiceId: null,
      customerId: null,
      supplierId: null,
      createdBy: CTX.userId,
      createdAt: '2026-06-01T10:00:00Z',
      updatedAt: '2026-06-01T10:00:00Z',
      version: 1,
      deletedAt: null,
    },
  ];

  const ledgerRepo = {
    findFiscalYearById: vi.fn().mockResolvedValue(OPEN_FY),
    findOpeningBalance: vi.fn().mockResolvedValue(null),
    listPaymentSupports: vi.fn().mockResolvedValue([
      {
        id: CASH_ID,
        organizationId: ORG_ID,
        name: 'Caisse',
        type: 'cash',
        allowNegative: false,
        isActive: true,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        version: 1,
        deletedAt: null,
      },
    ]),
    listTransactionsForCalculation: vi
      .fn()
      .mockResolvedValue(options.transactions),
    listTransactions: vi.fn().mockResolvedValue(sampleTx),
    findInventory: vi.fn().mockResolvedValue(options.inventory),
    closeFiscalYear: closeFiscalYearMock,
    createFiscalYear: createFiscalYearMock,
    upsertOpeningBalance: upsertOpeningBalanceMock,
  } as unknown as LedgerRepositoryPort;

  const auditRepo: AuditLogRepositoryPort = {
    record: auditRecordMock,
  };

  return {
    useCases: new ClosingAndExportUseCases(
      ledgerRepo,
      new SmtCalculationService(),
      auditRepo,
    ),
    closeFiscalYearMock,
    createFiscalYearMock,
    upsertOpeningBalanceMock,
    auditRecordMock,
  };
}

describe('ClosingAndExportUseCases — Clôture d’exercice & Exports', () => {
  it('refuse la clôture si toutes les opérations hors connexion ne sont pas synchronisées', async () => {
    const { useCases, closeFiscalYearMock } = createHarness({
      transactions: [],
      inventory: null,
    });

    await expect(
      useCases.closeFiscalYear(CTX, {
        organizationId: ORG_ID,
        fiscalYearId: FY_2026_ID,
        allOfflineOperationsSynced: false,
        nextFiscalYearId: FY_2027_ID,
        nextOpeningBalanceId: OB_2027_ID,
        nextFiscalYearLabel: 'Exercice 2027',
        nextStartDate: '2027-01-01',
        nextEndDate: '2027-12-31',
      }),
    ).rejects.toMatchObject({ code: 'UNPROCESSABLE_ENTITY' });

    expect(closeFiscalYearMock).not.toHaveBeenCalled();
  });

  it('refuse la clôture avec l’écart et ses causes possibles si le bilan est déséquilibré', async () => {
    const { useCases, closeFiscalYearMock } = createHarness({
      transactions: [
        {
          id: 'loan-1',
          paymentSupportId: CASH_ID,
          direction: 'in',
          amountXof: 100_000,
          accountNature: 'loan_in',
          smtCode: '16',
        },
      ],
      inventory: {
        id: 'inv-1',
        organizationId: ORG_ID,
        fiscalYearId: FY_2026_ID,
        inventoryDate: '2026-12-31',
        closingStockXof: 0,
        closingReceivablesXof: 0,
        closingPayablesXof: 0,
        closingEquipmentXof: 0,
        depreciationXof: 0,
        closingLoansXof: 0, // Oubli emprunt -> écart 100 000
        notes: null,
        createdAt: '2026-12-31T00:00:00Z',
        updatedAt: '2026-12-31T00:00:00Z',
        version: 1,
        deletedAt: null,
      },
    });

    await expect(
      useCases.closeFiscalYear(CTX, {
        organizationId: ORG_ID,
        fiscalYearId: FY_2026_ID,
        allOfflineOperationsSynced: true,
        nextFiscalYearId: FY_2027_ID,
        nextOpeningBalanceId: OB_2027_ID,
        nextFiscalYearLabel: 'Exercice 2027',
        nextStartDate: '2027-01-01',
        nextEndDate: '2027-12-31',
      }),
    ).rejects.toMatchObject({
      code: 'UNPROCESSABLE_ENTITY',
      details: expect.objectContaining({ balanceSheetGapXof: 100_000 }),
    });

    expect(closeFiscalYearMock).not.toHaveBeenCalled();
  });

  it('clôture l’exercice du jeu de recette, crée N+1 avec report d’ouverture exact et journalise dans audit_logs', async () => {
    const { useCases, closeFiscalYearMock, auditRecordMock } = createHarness({
      transactions: [
        {
          id: 't1',
          paymentSupportId: CASH_ID,
          direction: 'in',
          amountXof: 250_000,
          accountNature: 'equity_in',
          smtCode: '10',
        },
        {
          id: 't2',
          paymentSupportId: CASH_ID,
          direction: 'in',
          amountXof: 93_000,
          accountNature: 'revenue',
          smtCode: '70',
        },
        {
          id: 't3',
          paymentSupportId: CASH_ID,
          direction: 'out',
          amountXof: 212_240,
          accountNature: 'expense',
          smtCode: '60',
        },
      ],
      inventory: {
        id: 'inv-1',
        organizationId: ORG_ID,
        fiscalYearId: FY_2026_ID,
        inventoryDate: '2026-12-31',
        closingStockXof: 80_000,
        closingReceivablesXof: 0,
        closingPayablesXof: 0,
        closingEquipmentXof: 0,
        depreciationXof: 0,
        closingLoansXof: 0,
        notes: null,
        createdAt: '2026-12-31T00:00:00Z',
        updatedAt: '2026-12-31T00:00:00Z',
        version: 1,
        deletedAt: null,
      },
    });

    const result = await useCases.closeFiscalYear(CTX, {
      organizationId: ORG_ID,
      fiscalYearId: FY_2026_ID,
      allOfflineOperationsSynced: true,
      nextFiscalYearId: FY_2027_ID,
      nextOpeningBalanceId: OB_2027_ID,
      nextFiscalYearLabel: 'Exercice 2027',
      nextStartDate: '2027-01-01',
      nextEndDate: '2027-12-31',
    });

    expect(closeFiscalYearMock).toHaveBeenCalledOnce();
    expect(result.closedFiscalYear.status).toBe('closed');
    expect(result.closingSummary.netResultXof).toBe(-39_240);
    expect(result.closingSummary.balanceSheetGapXof).toBe(0);
    expect(result.nextFiscalYear.id).toBe(FY_2027_ID);
    expect(result.nextOpeningBalance.openingCapitalXof).toBe(210_760);
    expect(result.nextOpeningBalance.openingStockXof).toBe(80_000);
    expect(result.nextOpeningBalance.openingCashBySupport[CASH_ID]).toBe(
      130_760,
    );
    expect(auditRecordMock).toHaveBeenCalledWith(
      CTX,
      expect.objectContaining({ action: 'fiscal_year.closed' }),
    );
  });

  it('génère un export CSV UTF-8 (avec BOM Excel) contenant le journal et la synthèse SMT', async () => {
    const { useCases } = createHarness({
      transactions: [
        {
          id: 't1',
          paymentSupportId: CASH_ID,
          direction: 'in',
          amountXof: 93_000,
          accountNature: 'revenue',
          smtCode: '70',
        },
      ],
      inventory: null,
    });

    const csv = await useCases.exportCsv(CTX, ORG_ID, FY_2026_ID);
    expect(csv.filename).toBe('export_smt_exercice_2026.csv');
    expect(csv.content.startsWith('\uFEFF')).toBe(true);
    expect(csv.content).toContain('Vente marchandises');
    expect(csv.content).toContain('Total recettes;93000');
  });
});
