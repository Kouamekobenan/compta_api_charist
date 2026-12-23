import { DomainError } from '../common/domain-error.js';
import type {
  LedgerTransactionForCalc,
  SupportForCalc,
} from '../entities/ledger.entities.js';
import type {
  AccountNature,
  PaymentSupportType,
} from '../value-objects/enums.js';

export interface MonthlyBreakdown {
  month: string; // YYYY-MM
  totalReceiptsXof: number;
  totalDisbursementsXof: number;
  operatingRevenueXof: number;
  operatingExpenseXof: number;
  operatingResultXof: number;
  netCashFlowXof: number;
  cumulativeTreasuryXof: number;
  transactionsCount: number;
  isDeficit: boolean;
}

export interface AccountMonthlyBreakdown {
  smtCode: string;
  label: string;
  nature: AccountNature;
  inflowsXof: number;
  outflowsXof: number;
  netXof: number;
  transactionsCount: number;
}

export interface SupportMonthlyBreakdown {
  supportId: string;
  name: string;
  type: PaymentSupportType;
  inflowsXof: number;
  outflowsXof: number;
  netXof: number;
}

export interface MonthComparison {
  previousMonth: string | null;
  receiptsDeltaXof: number;
  receiptsDeltaPct: number | null;
  disbursementsDeltaXof: number;
  disbursementsDeltaPct: number | null;
  operatingResultDeltaXof: number;
}

export interface SelectedMonthDetail {
  month: string;
  summary: MonthlyBreakdown;
  comparison: MonthComparison;
  byAccount: AccountMonthlyBreakdown[];
  bySupport: SupportMonthlyBreakdown[];
  topExpenses: AccountMonthlyBreakdown[];
}

export interface SmtMonthlyReport {
  fiscalYearRange: { startDate: string; endDate: string };
  months: MonthlyBreakdown[];
  selectedMonth: SelectedMonthDetail | null;
}

export interface SmtMonthlyCalculationInput {
  startDate: string;
  endDate: string;
  openingCashBySupport: Record<string, number>;
  supports: SupportForCalc[];
  transactions: LedgerTransactionForCalc[];
  selectedMonth?: string;
}

const MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Agrégateur mensuel SMT (Côte d'Ivoire, XOF sans décimales).
 * Pure TypeScript — zéro import NestJS ou Supabase.
 */
export class SmtMonthlySummaryService {
  calculate(input: SmtMonthlyCalculationInput): SmtMonthlyReport {
    if (input.selectedMonth && !MONTH_REGEX.test(input.selectedMonth)) {
      throw new DomainError(
        'VALIDATION_ERROR',
        `Format de mois invalide "${input.selectedMonth}". Utilisez YYYY-MM (ex: 2026-12).`,
      );
    }

    const monthKeys = this.enumerateMonths(input.startDate, input.endDate);
    const openingTreasury = Object.values(input.openingCashBySupport).reduce(
      (sum, v) => sum + v,
      0,
    );

    const byMonth = new Map<
      string,
      {
        totalReceiptsXof: number;
        totalDisbursementsXof: number;
        operatingRevenueXof: number;
        operatingExpenseXof: number;
        transactionsCount: number;
        txs: LedgerTransactionForCalc[];
      }
    >();

    for (const m of monthKeys) {
      byMonth.set(m, {
        totalReceiptsXof: 0,
        totalDisbursementsXof: 0,
        operatingRevenueXof: 0,
        operatingExpenseXof: 0,
        transactionsCount: 0,
        txs: [],
      });
    }

    for (const tx of input.transactions) {
      const mKey = tx.entryDate?.slice(0, 7);
      if (!mKey) continue;
      let bucket = byMonth.get(mKey);
      if (!bucket) {
        bucket = {
          totalReceiptsXof: 0,
          totalDisbursementsXof: 0,
          operatingRevenueXof: 0,
          operatingExpenseXof: 0,
          transactionsCount: 0,
          txs: [],
        };
        byMonth.set(mKey, bucket);
      }

      bucket.transactionsCount += 1;
      bucket.txs.push(tx);

      if (tx.accountNature === 'transfer') {
        continue;
      }

      const signed = tx.direction === 'in' ? tx.amountXof : -tx.amountXof;
      if (tx.direction === 'in') {
        bucket.totalReceiptsXof += tx.amountXof;
      } else {
        bucket.totalDisbursementsXof += tx.amountXof;
      }

      if (tx.accountNature === 'revenue') {
        bucket.operatingRevenueXof += signed;
      } else if (
        tx.accountNature === 'expense' ||
        tx.accountNature === 'interest'
      ) {
        bucket.operatingExpenseXof += -signed;
      }
    }

    const sortedKeys = Array.from(byMonth.keys()).sort();
    let runningTreasury = openingTreasury;
    const months: MonthlyBreakdown[] = sortedKeys.map((month) => {
      const b = byMonth.get(month)!;
      const netCashFlowXof = b.totalReceiptsXof - b.totalDisbursementsXof;
      runningTreasury += netCashFlowXof;
      const operatingResultXof = b.operatingRevenueXof - b.operatingExpenseXof;

      return {
        month,
        totalReceiptsXof: b.totalReceiptsXof,
        totalDisbursementsXof: b.totalDisbursementsXof,
        operatingRevenueXof: b.operatingRevenueXof,
        operatingExpenseXof: b.operatingExpenseXof,
        operatingResultXof,
        netCashFlowXof,
        cumulativeTreasuryXof: runningTreasury,
        transactionsCount: b.transactionsCount,
        isDeficit: operatingResultXof < 0,
      };
    });

    // Choisir le mois détaillé : paramètre explicite > dernier mois avec activité > dernier mois
    const targetMonthKey =
      input.selectedMonth ??
      [...months].reverse().find((m) => m.transactionsCount > 0)?.month ??
      months[months.length - 1]?.month;

    const selectedMonth = targetMonthKey
      ? this.buildSelectedMonthDetail(
          targetMonthKey,
          months,
          byMonth.get(targetMonthKey)?.txs ?? [],
          input.supports,
        )
      : null;

    return {
      fiscalYearRange: {
        startDate: input.startDate,
        endDate: input.endDate,
      },
      months,
      selectedMonth,
    };
  }

  private buildSelectedMonthDetail(
    monthKey: string,
    months: MonthlyBreakdown[],
    txs: LedgerTransactionForCalc[],
    supports: SupportForCalc[],
  ): SelectedMonthDetail | null {
    const idx = months.findIndex((m) => m.month === monthKey);
    if (idx === -1) return null;

    const current = months[idx];
    const prev = idx > 0 ? months[idx - 1] : null;

    const calcPct = (currVal: number, prevVal: number): number | null => {
      if (prevVal === 0) return null;
      return Math.round(((currVal - prevVal) / Math.abs(prevVal)) * 1000) / 10;
    };

    const comparison: MonthComparison = {
      previousMonth: prev?.month ?? null,
      receiptsDeltaXof: current.totalReceiptsXof - (prev?.totalReceiptsXof ?? 0),
      receiptsDeltaPct: prev
        ? calcPct(current.totalReceiptsXof, prev.totalReceiptsXof)
        : null,
      disbursementsDeltaXof:
        current.totalDisbursementsXof - (prev?.totalDisbursementsXof ?? 0),
      disbursementsDeltaPct: prev
        ? calcPct(current.totalDisbursementsXof, prev.totalDisbursementsXof)
        : null,
      operatingResultDeltaXof:
        current.operatingResultXof - (prev?.operatingResultXof ?? 0),
    };

    // Répartition par compte SMT
    const accountMap = new Map<string, AccountMonthlyBreakdown>();
    for (const tx of txs) {
      if (tx.accountNature === 'transfer') continue;
      const key = tx.smtCode || 'AUTRE';
      let item = accountMap.get(key);
      if (!item) {
        item = {
          smtCode: key,
          label: tx.accountLabel ?? key,
          nature: tx.accountNature,
          inflowsXof: 0,
          outflowsXof: 0,
          netXof: 0,
          transactionsCount: 0,
        };
        accountMap.set(key, item);
      }
      if (tx.direction === 'in') {
        item.inflowsXof += tx.amountXof;
        item.netXof += tx.amountXof;
      } else {
        item.outflowsXof += tx.amountXof;
        item.netXof -= tx.amountXof;
      }
      item.transactionsCount += 1;
    }

    const byAccount = Array.from(accountMap.values()).sort(
      (a, b) =>
        b.inflowsXof + b.outflowsXof - (a.inflowsXof + a.outflowsXof),
    );

    const topExpenses = byAccount
      .filter((a) => a.nature === 'expense' || a.nature === 'interest')
      .sort((a, b) => b.outflowsXof - a.outflowsXof)
      .slice(0, 5);

    // Répartition par support de paiement
    const supportMap = new Map<string, SupportMonthlyBreakdown>();
    for (const s of supports) {
      supportMap.set(s.id, {
        supportId: s.id,
        name: s.name,
        type: s.type,
        inflowsXof: 0,
        outflowsXof: 0,
        netXof: 0,
      });
    }
    for (const tx of txs) {
      const sup = supportMap.get(tx.paymentSupportId);
      if (!sup) continue;
      if (tx.direction === 'in') {
        sup.inflowsXof += tx.amountXof;
        sup.netXof += tx.amountXof;
      } else {
        sup.outflowsXof += tx.amountXof;
        sup.netXof -= tx.amountXof;
      }
    }

    return {
      month: monthKey,
      summary: current,
      comparison,
      byAccount,
      bySupport: Array.from(supportMap.values()),
      topExpenses,
    };
  }

  private enumerateMonths(startDate: string, endDate: string): string[] {
    const startYear = Number.parseInt(startDate.slice(0, 4), 10);
    const startMonth = Number.parseInt(startDate.slice(5, 7), 10);
    const endYear = Number.parseInt(endDate.slice(0, 4), 10);
    const endMonth = Number.parseInt(endDate.slice(5, 7), 10);

    if (
      Number.isNaN(startYear) ||
      Number.isNaN(startMonth) ||
      Number.isNaN(endYear) ||
      Number.isNaN(endMonth)
    ) {
      return [];
    }

    const result: string[] = [];
    let y = startYear;
    let m = startMonth;
    let guard = 0;
    while ((y < endYear || (y === endYear && m <= endMonth)) && guard < 36) {
      result.push(`${y}-${String(m).padStart(2, '0')}`);
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
      guard += 1;
    }
    return result;
  }
}
