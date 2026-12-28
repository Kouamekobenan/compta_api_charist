import { DomainError } from '../../../domain/common/domain-error.js';
import { MoneyXof } from '../../../domain/common/money-xof.js';
import { assertValidUuid } from '../../../domain/common/uuid.js';
import type {
  Account,
  PaymentSupport,
} from '../../../domain/entities/core.entities.js';
import type {
  FiscalYear,
  Inventory,
  OpeningBalance,
  Transaction,
  Transfer,
} from '../../../domain/entities/ledger.entities.js';
import {
  type SmtAlert,
  SmtCalculationService,
  type SmtSummaryResult,
} from '../../../domain/services/smt-calculation.service.js';
import {
  type SmtMonthlyReport,
  SmtMonthlySummaryService,
} from '../../../domain/services/smt-monthly-summary.service.js';
import {
  ACCOUNT_NATURES,
  PAYMENT_SUPPORT_TYPES,
} from '../../../domain/value-objects/enums.js';
import { SmtCode } from '../../../domain/value-objects/smt-code.js';
import type { AuditLogRepositoryPort } from '../../ports/audit-and-email.ports.js';
import type {
  CreateAccountInput,
  CreateFiscalYearInput,
  CreatePaymentSupportInput,
  CreateTransactionInput,
  CreateTransferInput,
  LedgerRepositoryPort,
  ListTransactionsFilter,
  UpdatePaymentSupportInput,
  UpsertInventoryInput,
  UpsertOpeningBalanceInput,
} from '../../ports/ledger.repository.js';
import type { UserRequestContext } from '../../ports/organization.repository.js';

export interface RecordTransactionResult {
  transaction: Transaction;
  alerts: SmtAlert[];
}

export interface RecordTransferResult {
  transfer: Transfer;
  alerts: SmtAlert[];
}

export class LedgerUseCases {
  constructor(
    private readonly ledgerRepo: LedgerRepositoryPort,
    private readonly smtCalc: SmtCalculationService,
    private readonly auditLogRepo: AuditLogRepositoryPort,
    private readonly smtMonthly: SmtMonthlySummaryService = new SmtMonthlySummaryService(),
  ) {}

  // --- Accounts ---

  async listAccounts(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<Account[]> {
    return this.ledgerRepo.listAccounts(
      ctx,
      assertValidUuid(organizationId, 'organizationId'),
    );
  }

  async createAccount(
    ctx: UserRequestContext,
    input: CreateAccountInput,
  ): Promise<Account> {
    const id = assertValidUuid(input.id, 'id');
    const organizationId = assertValidUuid(
      input.organizationId,
      'organizationId',
    );
    const smtCode = SmtCode.create(input.smtCode).value;
    if (!ACCOUNT_NATURES.includes(input.nature)) {
      throw new DomainError('VALIDATION_ERROR', 'Nature de compte invalide.');
    }
    const label = input.label.trim();
    if (label.length < 2) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Le libellé du compte est trop court.',
      );
    }

    return this.ledgerRepo.createAccount(ctx, {
      id,
      organizationId,
      smtCode,
      label,
      nature: input.nature,
    });
  }

  // --- Payment supports ---

  async listPaymentSupports(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<PaymentSupport[]> {
    return this.ledgerRepo.listPaymentSupports(
      ctx,
      assertValidUuid(organizationId, 'organizationId'),
    );
  }

  async createPaymentSupport(
    ctx: UserRequestContext,
    input: CreatePaymentSupportInput,
  ): Promise<PaymentSupport> {
    const id = assertValidUuid(input.id, 'id');
    const organizationId = assertValidUuid(
      input.organizationId,
      'organizationId',
    );
    if (!PAYMENT_SUPPORT_TYPES.includes(input.type)) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Type de support de paiement invalide.',
      );
    }
    if (input.type === 'cash' && input.allowNegative) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Une caisse ne peut jamais autoriser de solde négatif.',
      );
    }

    return this.ledgerRepo.createPaymentSupport(ctx, {
      id,
      organizationId,
      name: input.name.trim(),
      type: input.type,
      allowNegative: input.type === 'cash' ? false : input.allowNegative,
    });
  }

  async updatePaymentSupport(
    ctx: UserRequestContext,
    organizationId: string,
    supportId: string,
    patch: UpdatePaymentSupportInput,
  ): Promise<PaymentSupport> {
    const validOrgId = assertValidUuid(organizationId, 'organizationId');
    const validSupportId = assertValidUuid(supportId, 'supportId');

    const existing = await this.ledgerRepo.findPaymentSupportById(
      ctx,
      validOrgId,
      validSupportId,
    );
    if (!existing) {
      throw new DomainError('NOT_FOUND', 'Support de paiement introuvable.');
    }
    if (existing.type === 'cash' && patch.allowNegative === true) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Une caisse ne peut jamais autoriser de solde négatif.',
      );
    }

    return this.ledgerRepo.updatePaymentSupport(
      ctx,
      validOrgId,
      validSupportId,
      {
        ...patch,
        ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
      },
    );
  }

  async deletePaymentSupport(
    ctx: UserRequestContext,
    organizationId: string,
    supportId: string,
  ): Promise<void> {
    const validOrgId = assertValidUuid(organizationId, 'organizationId');
    const validSupportId = assertValidUuid(supportId, 'supportId');

    const existing = await this.ledgerRepo.findPaymentSupportById(
      ctx,
      validOrgId,
      validSupportId,
    );
    if (!existing) {
      throw new DomainError('NOT_FOUND', 'Support de paiement introuvable.');
    }

    const txCount = await this.ledgerRepo.countTransactionsForSupport(
      ctx,
      validOrgId,
      validSupportId,
    );
    if (txCount > 0) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        `Impossible de supprimer "${existing.name}" car ${txCount} écriture(s) comptable(s) y sont rattachées. Désactivez-le plutôt (isActive: false) pour préserver votre historique SMT.`,
      );
    }

    await this.ledgerRepo.softDeletePaymentSupport(
      ctx,
      validOrgId,
      validSupportId,
    );

    await this.auditLogRepo.record(ctx, {
      actorId: ctx.userId,
      actorRole: 'owner',
      organizationId: validOrgId,
      action: 'payment_support.deleted',
      resourceType: 'payment_support',
      resourceId: validSupportId,
      metadata: { name: existing.name, type: existing.type },
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });
  }

  // --- Fiscal years & opening balance ---

  async listFiscalYears(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<FiscalYear[]> {
    return this.ledgerRepo.listFiscalYears(
      ctx,
      assertValidUuid(organizationId, 'organizationId'),
    );
  }

  async createFiscalYear(
    ctx: UserRequestContext,
    input: CreateFiscalYearInput,
  ): Promise<FiscalYear> {
    const id = assertValidUuid(input.id, 'id');
    const organizationId = assertValidUuid(
      input.organizationId,
      'organizationId',
    );
    if (input.endDate < input.startDate) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'La date de fin d’exercice doit être postérieure à la date de début.',
      );
    }
    return this.ledgerRepo.createFiscalYear(ctx, {
      ...input,
      id,
      organizationId,
      label: input.label.trim(),
    });
  }

  async getOpeningBalance(
    ctx: UserRequestContext,
    organizationId: string,
    fiscalYearId: string,
  ): Promise<OpeningBalance | null> {
    return this.ledgerRepo.findOpeningBalance(
      ctx,
      assertValidUuid(organizationId, 'organizationId'),
      assertValidUuid(fiscalYearId, 'fiscalYearId'),
    );
  }

  async upsertOpeningBalance(
    ctx: UserRequestContext,
    input: UpsertOpeningBalanceInput,
  ): Promise<OpeningBalance> {
    const id = assertValidUuid(input.id, 'id');
    const organizationId = assertValidUuid(
      input.organizationId,
      'organizationId',
    );
    const fiscalYearId = assertValidUuid(input.fiscalYearId, 'fiscalYearId');

    MoneyXof.of(input.openingCapitalXof);
    MoneyXof.nonNegative(input.openingStockXof);
    MoneyXof.nonNegative(input.openingReceivablesXof);
    MoneyXof.nonNegative(input.openingPayablesXof);
    MoneyXof.nonNegative(input.openingEquipmentXof);
    MoneyXof.nonNegative(input.openingLoansXof);
    for (const val of Object.values(input.openingCashBySupport)) {
      MoneyXof.of(val);
    }

    return this.ledgerRepo.upsertOpeningBalance(ctx, {
      ...input,
      id,
      organizationId,
      fiscalYearId,
    });
  }

  // --- Transactions (immuables, caisse négative refusée) ---

  async listTransactions(
    ctx: UserRequestContext,
    organizationId: string,
    filter?: ListTransactionsFilter,
  ): Promise<Transaction[]> {
    return this.ledgerRepo.listTransactions(
      ctx,
      assertValidUuid(organizationId, 'organizationId'),
      filter,
    );
  }

  async recordTransaction(
    ctx: UserRequestContext,
    input: CreateTransactionInput,
  ): Promise<RecordTransactionResult> {
    const id = assertValidUuid(input.id, 'id');
    const organizationId = assertValidUuid(
      input.organizationId,
      'organizationId',
    );
    const fiscalYearId = assertValidUuid(input.fiscalYearId, 'fiscalYearId');
    const paymentSupportId = assertValidUuid(
      input.paymentSupportId,
      'paymentSupportId',
    );
    const accountId = assertValidUuid(input.accountId, 'accountId');
    MoneyXof.positive(input.amountXof);

    const fy = await this.ledgerRepo.findFiscalYearById(
      ctx,
      organizationId,
      fiscalYearId,
    );
    if (!fy) {
      throw new DomainError('NOT_FOUND', 'Exercice comptable introuvable.');
    }
    if (fy.status === 'closed') {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        'Exercice clos : saisie impossible.',
      );
    }

    const support = await this.ledgerRepo.findPaymentSupportById(
      ctx,
      organizationId,
      paymentSupportId,
    );
    if (!support) {
      throw new DomainError('NOT_FOUND', 'Support de paiement introuvable.');
    }

    const alerts: SmtAlert[] = [];
    if (input.direction === 'out') {
      const currentBalance = await this.ledgerRepo.getSupportCurrentBalanceXof(
        ctx,
        organizationId,
        fiscalYearId,
        paymentSupportId,
      );
      const alert = this.smtCalc.validateSupportBalanceBeforeOutflow(
        support,
        currentBalance,
        input.amountXof,
      );
      if (alert) {
        alerts.push(alert);
      }
    }

    const transaction = await this.ledgerRepo.createTransaction(ctx, {
      ...input,
      id,
      organizationId,
      fiscalYearId,
      paymentSupportId,
      accountId,
      label: input.label.trim(),
    });

    return { transaction, alerts };
  }

  async reverseTransaction(
    ctx: UserRequestContext,
    organizationId: string,
    originalTxId: string,
    reversalId: string,
    reason?: string,
  ): Promise<Transaction> {
    const validOrgId = assertValidUuid(organizationId, 'organizationId');
    const validOriginalId = assertValidUuid(originalTxId, 'transactionId');
    const validReversalId = assertValidUuid(reversalId, 'reversalId');

    const original = await this.ledgerRepo.findTransactionById(
      ctx,
      validOrgId,
      validOriginalId,
    );
    if (!original) {
      throw new DomainError('NOT_FOUND', 'Écriture introuvable.');
    }
    if (original.status === 'reversed') {
      throw new DomainError(
        'CONFLICT',
        'Cette écriture a déjà été annulée par une écriture inverse.',
      );
    }

    const invertedDirection = original.direction === 'in' ? 'out' : 'in';

    const reversal = await this.ledgerRepo.reverseTransaction(
      ctx,
      validOrgId,
      validOriginalId,
      {
        id: validReversalId,
        organizationId: validOrgId,
        fiscalYearId: original.fiscalYearId,
        entryDate: new Date().toISOString().slice(0, 10),
        pieceNumber: original.pieceNumber,
        label: reason
          ? `Annulation (${reason.trim()}) : ${original.label}`
          : `Annulation : ${original.label}`,
        paymentSupportId: original.paymentSupportId,
        direction: invertedDirection,
        accountId: original.accountId,
        amountXof: original.amountXof,
        reversalOfId: original.id,
      },
    );

    await this.auditLogRepo.record(ctx, {
      actorId: ctx.userId,
      actorRole: 'member',
      organizationId: validOrgId,
      action: 'transaction.reversed',
      resourceType: 'transaction',
      resourceId: original.id,
      metadata: { reversalId: reversal.id, reason: reason ?? null },
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    return reversal;
  }

  // --- Transfers ---

  async listTransfers(
    ctx: UserRequestContext,
    organizationId: string,
    fiscalYearId?: string,
  ): Promise<Transfer[]> {
    return this.ledgerRepo.listTransfers(
      ctx,
      assertValidUuid(organizationId, 'organizationId'),
      fiscalYearId ? assertValidUuid(fiscalYearId, 'fiscalYearId') : undefined,
    );
  }

  async recordTransfer(
    ctx: UserRequestContext,
    input: CreateTransferInput,
  ): Promise<RecordTransferResult> {
    const id = assertValidUuid(input.id, 'id');
    const organizationId = assertValidUuid(
      input.organizationId,
      'organizationId',
    );
    const fiscalYearId = assertValidUuid(input.fiscalYearId, 'fiscalYearId');
    const fromSupportId = assertValidUuid(input.fromSupportId, 'fromSupportId');
    const toSupportId = assertValidUuid(input.toSupportId, 'toSupportId');
    const outTransactionId = assertValidUuid(
      input.outTransactionId,
      'outTransactionId',
    );
    const inTransactionId = assertValidUuid(
      input.inTransactionId,
      'inTransactionId',
    );
    const transferAccountId = assertValidUuid(
      input.transferAccountId,
      'transferAccountId',
    );

    if (fromSupportId === toSupportId) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Les supports source et destination d’un transfert doivent être différents.',
      );
    }
    MoneyXof.positive(input.amountXof);

    const fromSupport = await this.ledgerRepo.findPaymentSupportById(
      ctx,
      organizationId,
      fromSupportId,
    );
    if (!fromSupport) {
      throw new DomainError('NOT_FOUND', 'Support source introuvable.');
    }

    const alerts: SmtAlert[] = [];
    const currentBalance = await this.ledgerRepo.getSupportCurrentBalanceXof(
      ctx,
      organizationId,
      fiscalYearId,
      fromSupportId,
    );
    const alert = this.smtCalc.validateSupportBalanceBeforeOutflow(
      fromSupport,
      currentBalance,
      input.amountXof,
    );
    if (alert) {
      alerts.push(alert);
    }

    const transfer = await this.ledgerRepo.createTransfer(ctx, {
      ...input,
      id,
      organizationId,
      fiscalYearId,
      fromSupportId,
      toSupportId,
      outTransactionId,
      inTransactionId,
      transferAccountId,
      label: input.label.trim(),
    });

    return { transfer, alerts };
  }

  // --- Inventory ---

  async getInventory(
    ctx: UserRequestContext,
    organizationId: string,
    fiscalYearId: string,
  ): Promise<Inventory | null> {
    return this.ledgerRepo.findInventory(
      ctx,
      assertValidUuid(organizationId, 'organizationId'),
      assertValidUuid(fiscalYearId, 'fiscalYearId'),
    );
  }

  async upsertInventory(
    ctx: UserRequestContext,
    input: UpsertInventoryInput,
  ): Promise<Inventory> {
    const id = assertValidUuid(input.id, 'id');
    const organizationId = assertValidUuid(
      input.organizationId,
      'organizationId',
    );
    const fiscalYearId = assertValidUuid(input.fiscalYearId, 'fiscalYearId');

    MoneyXof.nonNegative(input.closingStockXof);
    MoneyXof.nonNegative(input.closingReceivablesXof);
    MoneyXof.nonNegative(input.closingPayablesXof);
    MoneyXof.nonNegative(input.closingEquipmentXof);
    MoneyXof.nonNegative(input.depreciationXof);
    MoneyXof.nonNegative(input.closingLoansXof);

    return this.ledgerRepo.upsertInventory(ctx, {
      ...input,
      id,
      organizationId,
      fiscalYearId,
    });
  }

  // --- Calcul SMT officiel (résultat, bilan, avoir net, écart) ---

  async getFiscalYearSummary(
    ctx: UserRequestContext,
    organizationId: string,
    fiscalYearId: string,
  ): Promise<SmtSummaryResult> {
    const validOrgId = assertValidUuid(organizationId, 'organizationId');
    const validFyId = assertValidUuid(fiscalYearId, 'fiscalYearId');

    const [fy, openingBalance, supports, transactions, inventory] =
      await Promise.all([
        this.ledgerRepo.findFiscalYearById(ctx, validOrgId, validFyId),
        this.ledgerRepo.findOpeningBalance(ctx, validOrgId, validFyId),
        this.ledgerRepo.listPaymentSupports(ctx, validOrgId),
        this.ledgerRepo.listTransactionsForCalculation(
          ctx,
          validOrgId,
          validFyId,
        ),
        this.ledgerRepo.findInventory(ctx, validOrgId, validFyId),
      ]);

    if (!fy) {
      throw new DomainError('NOT_FOUND', 'Exercice comptable introuvable.');
    }

    return this.smtCalc.calculate({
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
  }

  async getFiscalYearMonthlySummary(
    ctx: UserRequestContext,
    organizationId: string,
    fiscalYearId: string,
    month?: string,
  ): Promise<SmtMonthlyReport> {
    const validOrgId = assertValidUuid(organizationId, 'organizationId');
    const validFyId = assertValidUuid(fiscalYearId, 'fiscalYearId');

    const [fy, openingBalance, supports, transactions] = await Promise.all([
      this.ledgerRepo.findFiscalYearById(ctx, validOrgId, validFyId),
      this.ledgerRepo.findOpeningBalance(ctx, validOrgId, validFyId),
      this.ledgerRepo.listPaymentSupports(ctx, validOrgId),
      this.ledgerRepo.listTransactionsForCalculation(ctx, validOrgId, validFyId),
    ]);

    if (!fy) {
      throw new DomainError('NOT_FOUND', 'Exercice comptable introuvable.');
    }

    return this.smtMonthly.calculate({
      startDate: fy.startDate,
      endDate: fy.endDate,
      openingCashBySupport: openingBalance?.openingCashBySupport ?? {},
      supports,
      transactions,
      selectedMonth: month?.trim() || undefined,
    });
  }
}
