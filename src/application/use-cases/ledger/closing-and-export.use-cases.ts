import { DomainError } from '../../../domain/common/domain-error.js';
import { assertValidUuid } from '../../../domain/common/uuid.js';
import type {
  FiscalYear,
  Inventory,
  OpeningBalance,
  Transaction,
} from '../../../domain/entities/ledger.entities.js';
import {
  SmtCalculationService,
  type SmtSummaryResult,
} from '../../../domain/services/smt-calculation.service.js';
import type { AuditLogRepositoryPort } from '../../ports/audit-and-email.ports.js';
import type { LedgerRepositoryPort } from '../../ports/ledger.repository.js';
import type { UserRequestContext } from '../../ports/organization.repository.js';

export interface CloseFiscalYearInput {
  organizationId: string;
  fiscalYearId: string;
  allOfflineOperationsSynced: boolean;
  nextFiscalYearId: string;
  nextOpeningBalanceId: string;
  nextFiscalYearLabel: string;
  nextStartDate: string;
  nextEndDate: string;
}

export interface CloseFiscalYearResult {
  closedFiscalYear: FiscalYear;
  closingSummary: SmtSummaryResult;
  nextFiscalYear: FiscalYear;
  nextOpeningBalance: OpeningBalance;
}

export interface FiscalYearJsonExport {
  exportedAt: string;
  organizationId: string;
  fiscalYear: FiscalYear;
  openingBalance: OpeningBalance | null;
  inventory: Inventory | null;
  summary: SmtSummaryResult;
  transactions: Transaction[];
}

export class ClosingAndExportUseCases {
  constructor(
    private readonly ledgerRepo: LedgerRepositoryPort,
    private readonly smtCalc: SmtCalculationService,
    private readonly auditLogRepo: AuditLogRepositoryPort,
  ) {}

  async closeFiscalYear(
    ctx: UserRequestContext,
    input: CloseFiscalYearInput,
  ): Promise<CloseFiscalYearResult> {
    const orgId = assertValidUuid(input.organizationId, 'organizationId');
    const fyId = assertValidUuid(input.fiscalYearId, 'fiscalYearId');
    const nextFyId = assertValidUuid(
      input.nextFiscalYearId,
      'nextFiscalYearId',
    );
    const nextObId = assertValidUuid(
      input.nextOpeningBalanceId,
      'nextOpeningBalanceId',
    );

    if (!input.allOfflineOperationsSynced) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        'Clôture refusée : toutes les opérations hors connexion doivent être synchronisées avant la clôture.',
      );
    }

    if (input.nextEndDate < input.nextStartDate) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Les dates du nouvel exercice N+1 sont invalides.',
      );
    }

    const [fy, openingBalance, supports, transactions, inventory] =
      await Promise.all([
        this.ledgerRepo.findFiscalYearById(ctx, orgId, fyId),
        this.ledgerRepo.findOpeningBalance(ctx, orgId, fyId),
        this.ledgerRepo.listPaymentSupports(ctx, orgId),
        this.ledgerRepo.listTransactionsForCalculation(ctx, orgId, fyId),
        this.ledgerRepo.findInventory(ctx, orgId, fyId),
      ]);

    if (!fy) {
      throw new DomainError('NOT_FOUND', 'Exercice comptable introuvable.');
    }
    if (fy.status === 'closed') {
      throw new DomainError('CONFLICT', 'Cet exercice est déjà clos.');
    }

    const summary = this.smtCalc.calculate({
      openingBalance: openingBalance ?? {
        openingCapitalXof: 0,
        openingCashBySupport: {},
        openingStockXof: 0,
        openingReceivablesXof: 0,
        openingPayablesXof: 0,
        openingEquipmentXof: 0,
        openingLoansXof: 0,
      },
      supports,
      transactions,
      inventory,
    });

    // Vérification caisse négative
    const negativeCash = summary.supportBalances.find(
      (s) => s.type === 'cash' && s.closingBalanceXof < 0,
    );
    if (negativeCash) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        `Clôture refusée : solde négatif sur la caisse "${negativeCash.name}" (${negativeCash.closingBalanceXof} XOF).`,
      );
    }

    // Contrôle fondamental SMT : Actif net du bilan === Avoir net de clôture
    if (!summary.isBalanced) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        `Clôture refusée : écart de bilan de ${summary.balanceSheetGapXof} XOF.`,
        {
          balanceSheetGapXof: summary.balanceSheetGapXof,
          closingNetAssetsXof: summary.closingNetAssetsXof,
          closingNetWorthXof: summary.closingNetWorthXof,
          possibleCauses: summary.possibleGapCauses,
        },
      );
    }

    // 1. Verrouiller l'exercice courant en lecture seule
    const closedFiscalYear = await this.ledgerRepo.closeFiscalYear(
      ctx,
      orgId,
      fyId,
    );

    // 2. Créer l'exercice suivant (N+1)
    const nextFiscalYear = await this.ledgerRepo.createFiscalYear(ctx, {
      id: nextFyId,
      organizationId: orgId,
      label: input.nextFiscalYearLabel.trim(),
      startDate: input.nextStartDate,
      endDate: input.nextEndDate,
    });

    // 3. Créer la situation d'ouverture de N+1 à partir de la clôture de N
    const nextOpeningCashBySupport: Record<string, number> = {};
    for (const sb of summary.supportBalances) {
      nextOpeningCashBySupport[sb.supportId] = sb.closingBalanceXof;
    }

    const inv = inventory ?? {
      closingStockXof: 0,
      closingReceivablesXof: 0,
      closingPayablesXof: 0,
      closingEquipmentXof: openingBalance?.openingEquipmentXof ?? 0,
      depreciationXof: 0,
      closingLoansXof: openingBalance?.openingLoansXof ?? 0,
    };

    const nextOpeningBalance = await this.ledgerRepo.upsertOpeningBalance(ctx, {
      id: nextObId,
      organizationId: orgId,
      fiscalYearId: nextFiscalYear.id,
      openingCapitalXof: summary.closingNetWorthXof,
      openingCashBySupport: nextOpeningCashBySupport,
      openingStockXof: inv.closingStockXof,
      openingReceivablesXof: inv.closingReceivablesXof,
      openingPayablesXof: inv.closingPayablesXof,
      openingEquipmentXof: Math.max(
        0,
        inv.closingEquipmentXof - inv.depreciationXof,
      ),
      openingLoansXof: inv.closingLoansXof,
    });

    // 4. Inscrire la clôture au journal d'audit
    await this.auditLogRepo.record(ctx, {
      actorId: ctx.userId,
      actorRole: 'member',
      organizationId: orgId,
      action: 'fiscal_year.closed',
      resourceType: 'fiscal_year',
      resourceId: fyId,
      metadata: {
        closedLabel: fy.label,
        nextFiscalYearId: nextFiscalYear.id,
        netResultXof: summary.netResultXof,
        closingNetWorthXof: summary.closingNetWorthXof,
        closingTreasuryXof: summary.closingTreasuryXof,
      },
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    return {
      closedFiscalYear,
      closingSummary: summary,
      nextFiscalYear,
      nextOpeningBalance,
    };
  }

  async exportJson(
    ctx: UserRequestContext,
    organizationId: string,
    fiscalYearId: string,
  ): Promise<FiscalYearJsonExport> {
    const orgId = assertValidUuid(organizationId, 'organizationId');
    const fyId = assertValidUuid(fiscalYearId, 'fiscalYearId');

    const [fy, openingBalance, supports, txForCalc, transactions, inventory] =
      await Promise.all([
        this.ledgerRepo.findFiscalYearById(ctx, orgId, fyId),
        this.ledgerRepo.findOpeningBalance(ctx, orgId, fyId),
        this.ledgerRepo.listPaymentSupports(ctx, orgId),
        this.ledgerRepo.listTransactionsForCalculation(ctx, orgId, fyId),
        this.ledgerRepo.listTransactions(ctx, orgId, { fiscalYearId: fyId }),
        this.ledgerRepo.findInventory(ctx, orgId, fyId),
      ]);

    if (!fy) {
      throw new DomainError('NOT_FOUND', 'Exercice comptable introuvable.');
    }

    const summary = this.smtCalc.calculate({
      openingBalance: openingBalance ?? {
        openingCapitalXof: 0,
        openingCashBySupport: {},
        openingStockXof: 0,
        openingReceivablesXof: 0,
        openingPayablesXof: 0,
        openingEquipmentXof: 0,
        openingLoansXof: 0,
      },
      supports,
      transactions: txForCalc,
      inventory,
    });

    return {
      exportedAt: new Date().toISOString(),
      organizationId: orgId,
      fiscalYear: fy,
      openingBalance,
      inventory,
      summary,
      transactions,
    };
  }

  async exportCsv(
    ctx: UserRequestContext,
    organizationId: string,
    fiscalYearId: string,
  ): Promise<{ filename: string; content: string }> {
    const data = await this.exportJson(ctx, organizationId, fiscalYearId);

    const escapeCsv = (val: string | number | null | undefined): string => {
      if (val === null || val === undefined) return '';
      const str = String(val);
      if (str.includes(';') || str.includes('"') || str.includes('\n')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const lines: string[] = [
      [
        'Date',
        'Pièce',
        'Libellé',
        'Sens',
        'Montant (XOF)',
        'Statut',
        'Support ID',
        'Compte ID',
        'Annulation de',
      ].join(';'),
    ];

    for (const tx of data.transactions) {
      lines.push(
        [
          escapeCsv(tx.entryDate),
          escapeCsv(tx.pieceNumber),
          escapeCsv(tx.label),
          escapeCsv(tx.direction === 'in' ? 'RECETTE' : 'DÉPENSE'),
          escapeCsv(tx.amountXof),
          escapeCsv(tx.status),
          escapeCsv(tx.paymentSupportId),
          escapeCsv(tx.accountId),
          escapeCsv(tx.reversalOfId),
        ].join(';'),
      );
    }

    lines.push('');
    lines.push('SYNTHÈSE SMT (XOF);VALEUR');
    lines.push(`Total recettes;${data.summary.totalReceiptsXof}`);
    lines.push(`Total dépenses;${data.summary.totalDisbursementsXof}`);
    lines.push(`Trésorerie de clôture;${data.summary.closingTreasuryXof}`);
    lines.push(`Résultat net;${data.summary.netResultXof}`);
    lines.push(`Avoir net de clôture;${data.summary.closingNetWorthXof}`);
    lines.push(`Actif net du bilan;${data.summary.closingNetAssetsXof}`);
    lines.push(`Écart de bilan;${data.summary.balanceSheetGapXof}`);

    const safeLabel = data.fiscalYear.label
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .toLowerCase();

    // BOM UTF-8 pour compatibilité Excel en Côte d'Ivoire
    return {
      filename: `export_smt_${safeLabel}.csv`,
      content: `\uFEFF${lines.join('\r\n')}`,
    };
  }
}
