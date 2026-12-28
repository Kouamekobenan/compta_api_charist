import { DomainError } from '../common/domain-error.js';
import { MoneyXof } from '../common/money-xof.js';
import type {
  Inventory,
  LedgerTransactionForCalc,
  OpeningBalance,
  SupportForCalc,
} from '../entities/ledger.entities.js';
import type { PaymentSupportType } from '../value-objects/enums.js';

export interface SupportBalanceSummary {
  supportId: string;
  name: string;
  type: PaymentSupportType;
  openingBalanceXof: number;
  inflowsXof: number;
  outflowsXof: number;
  closingBalanceXof: number;
}

export interface SmtAlert {
  code:
    | 'NEGATIVE_SUPPORT_BALANCE'
    | 'BALANCE_SHEET_MISMATCH'
    | 'PLANNED_BUDGET_EXCEEDED';
  severity: 'warning' | 'error';
  message: string;
  details?: Record<string, unknown>;
}

export interface SmtCalculationInput {
  openingBalance: Pick<
    OpeningBalance,
    | 'openingCapitalXof'
    | 'openingCashBySupport'
    | 'openingStockXof'
    | 'openingReceivablesXof'
    | 'openingPayablesXof'
    | 'openingEquipmentXof'
    | 'openingLoansXof'
  >;
  supports: SupportForCalc[];
  transactions: LedgerTransactionForCalc[];
  inventory?: Pick<
    Inventory,
    | 'closingStockXof'
    | 'closingReceivablesXof'
    | 'closingPayablesXof'
    | 'closingEquipmentXof'
    | 'depreciationXof'
    | 'closingLoansXof'
  > | null;
}

export interface SmtSummaryResult {
  /** Total des encaissements de trésorerie (hors transferts internes) */
  totalReceiptsXof: number;
  /** Total des décaissements de trésorerie (hors transferts internes) */
  totalDisbursementsXof: number;
  /** Trésorerie totale de clôture (tous supports confondus) */
  closingTreasuryXof: number;
  supportBalances: SupportBalanceSummary[];

  /** Éléments du compte de résultat */
  operatingRevenueXof: number;
  operatingExpenseXof: number;
  interestExpenseXof: number;
  stockVariationXof: number;
  receivablesVariationXof: number;
  payablesVariationXof: number;
  depreciationXof: number;
  /** Résultat net (positif = bénéfice, négatif = perte) */
  netResultXof: number;

  /** Éléments hors résultat */
  equityContributionsXof: number;
  equityWithdrawalsXof: number;
  loansReceivedXof: number;
  loanPrincipalRepaymentsXof: number;
  equipmentPurchasesXof: number;

  /** Bilan et contrôle d'équilibre */
  closingNetWorthXof: number;
  closingNetAssetsXof: number;
  balanceSheetGapXof: number;
  isBalanced: boolean;
  possibleGapCauses: string[];
  alerts: SmtAlert[];
}

/**
 * Moteur de calcul SMT officiel (Côte d'Ivoire, XOF sans décimales).
 * Pure TypeScript — zéro dépendance NestJS ou Supabase.
 */
export class SmtCalculationService {
  /**
   * Vérifie la règle de trésorerie avant l'enregistrement d'une sortie :
   * - Caisse négative : REFUSÉE (DomainError UNPROCESSABLE_ENTITY)
   * - Autres supports négatifs : AUTORISÉE avec alerte
   */
  validateSupportBalanceBeforeOutflow(
    support: SupportForCalc,
    currentBalanceXof: number,
    outflowAmountXof: number,
  ): SmtAlert | null {
    MoneyXof.of(currentBalanceXof);
    MoneyXof.positive(outflowAmountXof);

    const projected = currentBalanceXof - outflowAmountXof;
    if (projected >= 0) {
      return null;
    }

    if (support.type === 'cash' || !support.allowNegative) {
      if (support.type === 'cash') {
        throw new DomainError(
          'UNPROCESSABLE_ENTITY',
          `Opération refusée : la caisse "${support.name}" deviendrait négative (${projected} XOF).`,
          {
            supportId: support.id,
            currentBalanceXof,
            outflowAmountXof,
            projectedBalanceXof: projected,
          },
        );
      }
    }

    return {
      code: 'NEGATIVE_SUPPORT_BALANCE',
      severity: 'warning',
      message: `Alerte : le support "${support.name}" passe en solde négatif (${projected} XOF).`,
      details: {
        supportId: support.id,
        supportType: support.type,
        projectedBalanceXof: projected,
      },
    };
  }

  calculate(input: SmtCalculationInput): SmtSummaryResult {
    const ob = input.openingBalance;
    const inv = input.inventory ?? {
      closingStockXof: 0,
      closingReceivablesXof: 0,
      closingPayablesXof: 0,
      closingEquipmentXof: ob.openingEquipmentXof,
      depreciationXof: 0,
      closingLoansXof: ob.openingLoansXof,
    };

    const supportMap = new Map<string, SupportBalanceSummary>();
    for (const s of input.supports) {
      const opening = ob.openingCashBySupport[s.id] ?? 0;
      MoneyXof.of(opening);
      supportMap.set(s.id, {
        supportId: s.id,
        name: s.name,
        type: s.type,
        openingBalanceXof: opening,
        inflowsXof: 0,
        outflowsXof: 0,
        closingBalanceXof: opening,
      });
    }

    let totalReceiptsXof = 0;
    let totalDisbursementsXof = 0;

    let operatingRevenueXof = 0;
    let operatingExpenseXof = 0;
    let interestExpenseXof = 0;

    let equityContributionsXof = 0;
    let equityWithdrawalsXof = 0;
    let loansReceivedXof = 0;
    let loanPrincipalRepaymentsXof = 0;
    let equipmentPurchasesXof = 0;

    for (const tx of input.transactions) {
      MoneyXof.positive(tx.amountXof);
      const signedAmount = tx.direction === 'in' ? tx.amountXof : -tx.amountXof;

      // Mise à jour du support de trésorerie
      const sup = supportMap.get(tx.paymentSupportId);
      if (sup) {
        if (tx.direction === 'in') {
          sup.inflowsXof += tx.amountXof;
        } else {
          sup.outflowsXof += tx.amountXof;
        }
        sup.closingBalanceXof += signedAmount;
      }

      // Transferts internes : neutres sur les recettes/dépenses globales et sur le résultat
      if (tx.accountNature === 'transfer') {
        continue;
      }

      if (tx.direction === 'in') {
        totalReceiptsXof += tx.amountXof;
      } else {
        totalDisbursementsXof += tx.amountXof;
      }

      switch (tx.accountNature) {
        case 'revenue':
          operatingRevenueXof += signedAmount;
          break;
        case 'expense':
          operatingExpenseXof += -signedAmount;
          break;
        case 'interest':
          interestExpenseXof += -signedAmount;
          break;
        case 'equity_in':
          equityContributionsXof += signedAmount;
          break;
        case 'equity_out':
          equityWithdrawalsXof += -signedAmount;
          break;
        case 'loan_in':
          loansReceivedXof += signedAmount;
          break;
        case 'loan_repayment':
          loanPrincipalRepaymentsXof += -signedAmount;
          break;
        case 'equipment':
          equipmentPurchasesXof += -signedAmount;
          break;
      }
    }

    const supportBalances = Array.from(supportMap.values());
    const closingTreasuryXof = supportBalances.reduce(
      (sum, s) => sum + s.closingBalanceXof,
      0,
    );

    // Variations d'inventaire reportées automatiquement vers le résultat
    const stockVariationXof = inv.closingStockXof - ob.openingStockXof;
    const receivablesVariationXof =
      inv.closingReceivablesXof - ob.openingReceivablesXof;
    const payablesVariationXof = inv.closingPayablesXof - ob.openingPayablesXof;
    const depreciationXof = inv.depreciationXof;

    const netResultXof =
      operatingRevenueXof -
      operatingExpenseXof -
      interestExpenseXof +
      stockVariationXof +
      receivablesVariationXof -
      payablesVariationXof -
      depreciationXof;

    // Avoir net de clôture = capital d'ouverture + apports − retraits + résultat
    const closingNetWorthXof =
      ob.openingCapitalXof +
      equityContributionsXof -
      equityWithdrawalsXof +
      netResultXof;

    // Actif net du bilan = trésorerie + stock + créances + matériel net − dettes − emprunts
    const netEquipmentClosingXof = inv.closingEquipmentXof - depreciationXof;
    const closingNetAssetsXof =
      closingTreasuryXof +
      inv.closingStockXof +
      inv.closingReceivablesXof +
      netEquipmentClosingXof -
      inv.closingPayablesXof -
      inv.closingLoansXof;

    const balanceSheetGapXof = closingNetAssetsXof - closingNetWorthXof;
    const isBalanced = balanceSheetGapXof === 0;

    const alerts: SmtAlert[] = [];
    for (const s of supportBalances) {
      if (s.closingBalanceXof < 0) {
        alerts.push({
          code: 'NEGATIVE_SUPPORT_BALANCE',
          severity: s.type === 'cash' ? 'error' : 'warning',
          message: `Solde négatif détecté sur "${s.name}" (${s.closingBalanceXof} XOF).`,
          details: {
            supportId: s.supportId,
            type: s.type,
            closingBalanceXof: s.closingBalanceXof,
          },
        });
      }
    }

    const possibleGapCauses: string[] = [];
    if (!isBalanced) {
      const expectedEquipment = ob.openingEquipmentXof + equipmentPurchasesXof;
      if (inv.closingEquipmentXof !== expectedEquipment) {
        possibleGapCauses.push(
          `Matériel brut attendu (${expectedEquipment} XOF) différent de l'inventaire (${inv.closingEquipmentXof} XOF).`,
        );
      }
      const expectedLoans =
        ob.openingLoansXof + loansReceivedXof - loanPrincipalRepaymentsXof;
      if (inv.closingLoansXof !== expectedLoans) {
        possibleGapCauses.push(
          `Emprunts de clôture attendus (${expectedLoans} XOF) différents de l'inventaire (${inv.closingLoansXof} XOF).`,
        );
      }
      const openingCashTotal = Object.values(ob.openingCashBySupport).reduce(
        (sum, v) => sum + v,
        0,
      );
      const openingNetAssets =
        openingCashTotal +
        ob.openingStockXof +
        ob.openingReceivablesXof +
        ob.openingEquipmentXof -
        ob.openingPayablesXof -
        ob.openingLoansXof;
      if (openingNetAssets !== ob.openingCapitalXof) {
        possibleGapCauses.push(
          `Situation d'ouverture déséquilibrée : actif net initial (${openingNetAssets} XOF) ≠ capital d'ouverture (${ob.openingCapitalXof} XOF).`,
        );
      }
      if (possibleGapCauses.length === 0) {
        possibleGapCauses.push(
          'Vérifiez que toutes les opérations hors connexion sont synchronisées et que l’inventaire de clôture est complet.',
        );
      }

      alerts.push({
        code: 'BALANCE_SHEET_MISMATCH',
        severity: 'error',
        message: `Écart de bilan de ${balanceSheetGapXof} XOF : clôture impossible tant que l'écart n'est pas nul.`,
        details: {
          balanceSheetGapXof,
          closingNetAssetsXof,
          closingNetWorthXof,
          possibleCauses: possibleGapCauses,
        },
      });
    }

    return {
      totalReceiptsXof,
      totalDisbursementsXof,
      closingTreasuryXof,
      supportBalances,
      operatingRevenueXof,
      operatingExpenseXof,
      interestExpenseXof,
      stockVariationXof,
      receivablesVariationXof,
      payablesVariationXof,
      depreciationXof,
      netResultXof,
      equityContributionsXof,
      equityWithdrawalsXof,
      loansReceivedXof,
      loanPrincipalRepaymentsXof,
      equipmentPurchasesXof,
      closingNetWorthXof,
      closingNetAssetsXof,
      balanceSheetGapXof,
      isBalanced,
      possibleGapCauses,
      alerts,
    };
  }
}
