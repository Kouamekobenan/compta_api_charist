import { describe, expect, it } from 'vitest';
import type {
  LedgerTransactionForCalc,
  SupportForCalc,
} from '../../../src/domain/entities/ledger.entities.js';
import { SmtMonthlySummaryService } from '../../../src/domain/services/smt-monthly-summary.service.js';

describe('SmtMonthlySummaryService — Visualisation mensuelle SMT', () => {
  const service = new SmtMonthlySummaryService();

  const supports: SupportForCalc[] = [
    { id: 'cash', name: 'Caisse', type: 'cash', allowNegative: false },
    { id: 'om', name: 'Orange Money', type: 'orange_money', allowNegative: true },
  ];

  it('calcule les 12 mois, la trésorerie cumulée, la comparaison M vs M-1 et les répartitions par compte/support', () => {
    const transactions: LedgerTransactionForCalc[] = [
      // Janvier 2026 : ventes 200 000, achats 120 000 -> résultat +80 000
      {
        id: 't1',
        entryDate: '2026-01-10',
        paymentSupportId: 'cash',
        direction: 'in',
        amountXof: 200_000,
        accountNature: 'revenue',
        smtCode: '70',
        accountLabel: 'Ventes de marchandises',
      },
      {
        id: 't2',
        entryDate: '2026-01-15',
        paymentSupportId: 'cash',
        direction: 'out',
        amountXof: 120_000,
        accountNature: 'expense',
        smtCode: '60',
        accountLabel: 'Achats de marchandises',
      },
      // Février 2026 : ventes 300 000 (70 + 7C), dépenses 150 000 (60 + 62), transfert interne 50 000 (neutre)
      {
        id: 't3',
        entryDate: '2026-02-05',
        paymentSupportId: 'om',
        direction: 'in',
        amountXof: 250_000,
        accountNature: 'revenue',
        smtCode: '70',
        accountLabel: 'Ventes de marchandises',
      },
      {
        id: 't4',
        entryDate: '2026-02-08',
        paymentSupportId: 'cash',
        direction: 'in',
        amountXof: 50_000,
        accountNature: 'revenue',
        smtCode: '7C',
        accountLabel: 'Autres recettes (7C)',
      },
      {
        id: 't5',
        entryDate: '2026-02-12',
        paymentSupportId: 'om',
        direction: 'out',
        amountXof: 100_000,
        accountNature: 'expense',
        smtCode: '60',
        accountLabel: 'Achats de marchandises',
      },
      {
        id: 't6',
        entryDate: '2026-02-20',
        paymentSupportId: 'cash',
        direction: 'out',
        amountXof: 50_000,
        accountNature: 'expense',
        smtCode: '62',
        accountLabel: 'Loyer & Électricité',
      },
      {
        id: 't7a',
        entryDate: '2026-02-21',
        paymentSupportId: 'cash',
        direction: 'out',
        amountXof: 50_000,
        accountNature: 'transfer',
        smtCode: '58',
        accountLabel: 'Virements internes',
      },
      {
        id: 't7b',
        entryDate: '2026-02-21',
        paymentSupportId: 'om',
        direction: 'in',
        amountXof: 50_000,
        accountNature: 'transfer',
        smtCode: '58',
        accountLabel: 'Virements internes',
      },
    ];

    const report = service.calculate({
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      openingCashBySupport: { cash: 100_000, om: 0 },
      supports,
      transactions,
      selectedMonth: '2026-02',
    });

    expect(report.months).toHaveLength(12);

    const jan = report.months[0];
    expect(jan.month).toBe('2026-01');
    expect(jan.operatingResultXof).toBe(80_000);
    expect(jan.cumulativeTreasuryXof).toBe(180_000); // 100k + 80k

    const feb = report.months[1];
    expect(feb.month).toBe('2026-02');
    expect(feb.totalReceiptsXof).toBe(300_000); // Transfert 50k exclu !
    expect(feb.totalDisbursementsXof).toBe(150_000);
    expect(feb.operatingResultXof).toBe(150_000);
    expect(feb.cumulativeTreasuryXof).toBe(330_000); // 180k + 150k

    // Comparaison Février vs Janvier
    expect(report.selectedMonth?.month).toBe('2026-02');
    expect(report.selectedMonth?.comparison.previousMonth).toBe('2026-01');
    expect(report.selectedMonth?.comparison.receiptsDeltaXof).toBe(100_000);
    expect(report.selectedMonth?.comparison.receiptsDeltaPct).toBe(50);
    expect(report.selectedMonth?.comparison.operatingResultDeltaXof).toBe(
      70_000,
    );

    // Top dépenses de Février : 60 (100 000) puis 62 (50 000)
    expect(report.selectedMonth?.topExpenses).toHaveLength(2);
    expect(report.selectedMonth?.topExpenses[0].smtCode).toBe('60');
    expect(report.selectedMonth?.topExpenses[0].outflowsXof).toBe(100_000);
    expect(report.selectedMonth?.topExpenses[1].smtCode).toBe('62');
  });

  it('rejette un format de mois invalide', () => {
    expect(() =>
      service.calculate({
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        openingCashBySupport: {},
        supports,
        transactions: [],
        selectedMonth: '2026-13',
      }),
    ).toThrow(/YYYY-MM/);
  });
});
