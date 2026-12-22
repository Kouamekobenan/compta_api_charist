import { describe, expect, it } from 'vitest';
import type {
  LedgerTransactionForCalc,
  SupportForCalc,
} from '../../../src/domain/entities/ledger.entities.js';
import { SmtCalculationService } from '../../../src/domain/services/smt-calculation.service.js';

describe('SmtCalculationService — Moteur de calcul SMT (XOF)', () => {
  const service = new SmtCalculationService();

  const cashSupport: SupportForCalc = {
    id: 'sup-cash',
    name: 'Caisse principale',
    type: 'cash',
    allowNegative: false,
  };

  const orangeMoneySupport: SupportForCalc = {
    id: 'sup-om',
    name: 'Orange Money',
    type: 'orange_money',
    allowNegative: true,
  };

  const zeroOpening = {
    openingCapitalXof: 0,
    openingCashBySupport: {},
    openingStockXof: 0,
    openingReceivablesXof: 0,
    openingPayablesXof: 0,
    openingEquipmentXof: 0,
    openingLoansXof: 0,
  };

  it('valide exactement le jeu de recette officiel (343 000 / 212 240 / 130 760 / -119 240 / stock 80 000 -> -39 240 et écart 0)', () => {
    const transactions: LedgerTransactionForCalc[] = [
      // Apport exploitant (hors résultat) = 250 000
      {
        id: 'tx-1',
        paymentSupportId: cashSupport.id,
        direction: 'in',
        amountXof: 250_000,
        accountNature: 'equity_in',
        smtCode: '10',
      },
      // Ventes marchandises (70) + autres recettes (7C, 7D) = 93 000
      {
        id: 'tx-2',
        paymentSupportId: cashSupport.id,
        direction: 'in',
        amountXof: 70_000,
        accountNature: 'revenue',
        smtCode: '70',
      },
      {
        id: 'tx-3',
        paymentSupportId: cashSupport.id,
        direction: 'in',
        amountXof: 15_000,
        accountNature: 'revenue',
        smtCode: '7C',
      },
      {
        id: 'tx-4',
        paymentSupportId: cashSupport.id,
        direction: 'in',
        amountXof: 8_000,
        accountNature: 'revenue',
        smtCode: '7D',
      },
      // Dépenses d'exploitation = 212 240
      {
        id: 'tx-5',
        paymentSupportId: cashSupport.id,
        direction: 'out',
        amountXof: 212_240,
        accountNature: 'expense',
        smtCode: '60',
      },
    ];

    // 1. Sans stock final
    const withoutStock = service.calculate({
      openingBalance: zeroOpening,
      supports: [cashSupport],
      transactions,
      inventory: null,
    });

    expect(withoutStock.totalReceiptsXof).toBe(343_000);
    expect(withoutStock.totalDisbursementsXof).toBe(212_240);
    expect(withoutStock.closingTreasuryXof).toBe(130_760);
    expect(withoutStock.netResultXof).toBe(-119_240);
    expect(withoutStock.closingNetWorthXof).toBe(130_760);
    expect(withoutStock.closingNetAssetsXof).toBe(130_760);
    expect(withoutStock.balanceSheetGapXof).toBe(0);
    expect(withoutStock.isBalanced).toBe(true);

    // 2. Avec stock final = 80 000
    const withStock = service.calculate({
      openingBalance: zeroOpening,
      supports: [cashSupport],
      transactions,
      inventory: {
        closingStockXof: 80_000,
        closingReceivablesXof: 0,
        closingPayablesXof: 0,
        closingEquipmentXof: 0,
        depreciationXof: 0,
        closingLoansXof: 0,
      },
    });

    expect(withStock.totalReceiptsXof).toBe(343_000);
    expect(withStock.totalDisbursementsXof).toBe(212_240);
    expect(withStock.closingTreasuryXof).toBe(130_760);
    expect(withStock.stockVariationXof).toBe(80_000);
    expect(withStock.netResultXof).toBe(-39_240);
    expect(withStock.closingNetWorthXof).toBe(210_760);
    expect(withStock.closingNetAssetsXof).toBe(210_760);
    expect(withStock.balanceSheetGapXof).toBe(0);
    expect(withStock.isBalanced).toBe(true);
  });

  it('exclut apports, retraits, emprunts, remboursements capital, achats matériel et transferts du résultat, mais inclut les intérêts et amortissements', () => {
    const transactions: LedgerTransactionForCalc[] = [
      // Apport 500 000 (hors résultat)
      {
        id: 't1',
        paymentSupportId: cashSupport.id,
        direction: 'in',
        amountXof: 500_000,
        accountNature: 'equity_in',
        smtCode: '10',
      },
      // Emprunt 200 000 (hors résultat)
      {
        id: 't2',
        paymentSupportId: orangeMoneySupport.id,
        direction: 'in',
        amountXof: 200_000,
        accountNature: 'loan_in',
        smtCode: '16',
      },
      // Remboursement capital 50 000 (hors résultat)
      {
        id: 't3',
        paymentSupportId: orangeMoneySupport.id,
        direction: 'out',
        amountXof: 50_000,
        accountNature: 'loan_repayment',
        smtCode: '16R',
      },
      // Intérêts d'emprunt 15 000 (DANS le résultat)
      {
        id: 't4',
        paymentSupportId: orangeMoneySupport.id,
        direction: 'out',
        amountXof: 15_000,
        accountNature: 'interest',
        smtCode: '67',
      },
      // Achat matériel 120 000 (hors résultat)
      {
        id: 't5',
        paymentSupportId: cashSupport.id,
        direction: 'out',
        amountXof: 120_000,
        accountNature: 'equipment',
        smtCode: '24',
      },
      // Transfert Caisse -> Orange Money 100 000 (neutre)
      {
        id: 't6a',
        paymentSupportId: cashSupport.id,
        direction: 'out',
        amountXof: 100_000,
        accountNature: 'transfer',
        smtCode: '58',
      },
      {
        id: 't6b',
        paymentSupportId: orangeMoneySupport.id,
        direction: 'in',
        amountXof: 100_000,
        accountNature: 'transfer',
        smtCode: '58',
      },
      // Retrait exploitant 30 000 (hors résultat)
      {
        id: 't7',
        paymentSupportId: cashSupport.id,
        direction: 'out',
        amountXof: 30_000,
        accountNature: 'equity_out',
        smtCode: '10R',
      },
      // Ventes 300 000 (dans résultat)
      {
        id: 't8',
        paymentSupportId: cashSupport.id,
        direction: 'in',
        amountXof: 300_000,
        accountNature: 'revenue',
        smtCode: '70',
      },
    ];

    const summary = service.calculate({
      openingBalance: zeroOpening,
      supports: [cashSupport, orangeMoneySupport],
      transactions,
      inventory: {
        closingStockXof: 0,
        closingReceivablesXof: 40_000,
        closingPayablesXof: 25_000,
        closingEquipmentXof: 120_000,
        depreciationXof: 20_000,
        closingLoansXof: 150_000, // 200 000 - 50 000
      },
    });

    // Résultat = 300 000 - 15 000 (intérêts) + 40 000 (créances) - 25 000 (dettes) - 20 000 (amort.) = 280 000
    expect(summary.netResultXof).toBe(280_000);
    // Avoir net = 0 + 500 000 - 30 000 + 280 000 = 750 000
    expect(summary.closingNetWorthXof).toBe(750_000);
    // Trésorerie = Caisse(500k-120k-100k-30k+300k = 550k) + OM(200k-50k-15k+100k = 235k) = 785k
    expect(summary.closingTreasuryXof).toBe(785_000);
    // Actif net = 785k + 40k + (120k - 20k) - 25k - 150k = 750 000
    expect(summary.closingNetAssetsXof).toBe(750_000);
    expect(summary.balanceSheetGapXof).toBe(0);
    expect(summary.isBalanced).toBe(true);
  });

  it('refuse une caisse négative mais autorise un autre support négatif avec alerte', () => {
    expect(() =>
      service.validateSupportBalanceBeforeOutflow(cashSupport, 10_000, 15_000),
    ).toThrow(/caisse/i);

    const alert = service.validateSupportBalanceBeforeOutflow(
      orangeMoneySupport,
      10_000,
      15_000,
    );
    expect(alert).not.toBeNull();
    expect(alert?.code).toBe('NEGATIVE_SUPPORT_BALANCE');
    expect(alert?.severity).toBe('warning');
  });

  it('signale un écart de bilan et ses causes possibles si l’inventaire est incohérent', () => {
    const summary = service.calculate({
      openingBalance: zeroOpening,
      supports: [cashSupport],
      transactions: [
        {
          id: 'loan-1',
          paymentSupportId: cashSupport.id,
          direction: 'in',
          amountXof: 100_000,
          accountNature: 'loan_in',
          smtCode: '16',
        },
      ],
      inventory: {
        closingStockXof: 0,
        closingReceivablesXof: 0,
        closingPayablesXof: 0,
        closingEquipmentXof: 0,
        depreciationXof: 0,
        closingLoansXof: 0, // Oubli de reporter l'emprunt de 100 000
      },
    });

    expect(summary.isBalanced).toBe(false);
    expect(summary.balanceSheetGapXof).toBe(100_000);
    expect(summary.possibleGapCauses.length).toBeGreaterThan(0);
    expect(summary.possibleGapCauses[0]).toMatch(/Emprunts/i);
  });
});
