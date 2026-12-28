import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { UserRequestContext } from '../../application/ports/organization.repository.js';
import { ClosingAndExportUseCases } from '../../application/use-cases/ledger/closing-and-export.use-cases.js';
import { LedgerUseCases } from '../../application/use-cases/ledger/ledger.use-cases.js';
import { CurrentUserContext } from '../../presentation/decorators/current-user.decorator.js';
import { OrgRoles } from '../../presentation/decorators/org-roles.decorator.js';
import { OrganizationRoleGuard } from '../../presentation/guards/organization-role.guard.js';
import { SupabaseJwtGuard } from '../../presentation/guards/supabase-jwt.guard.js';
import {
  CloseFiscalYearDto,
  CreateAccountDto,
  CreateFiscalYearDto,
  CreatePaymentSupportDto,
  CreateTransactionDto,
  CreateTransferDto,
  ReverseTransactionDto,
  UpdatePaymentSupportDto,
  UpsertInventoryDto,
  UpsertOpeningBalanceDto,
} from './ledger.dto.js';

@ApiTags('ledger')
@ApiBearerAuth('supabase-jwt')
@UseGuards(SupabaseJwtGuard, OrganizationRoleGuard)
@Controller('organizations/:orgId')
export class LedgerController {
  constructor(
    private readonly ledgerUseCases: LedgerUseCases,
    private readonly closingAndExportUseCases: ClosingAndExportUseCases,
  ) {}

  // --- Plan de comptes ---

  @Get('accounts')
  @ApiOperation({ summary: 'Lister les comptes SMT de l’entreprise' })
  listAccounts(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
  ) {
    return this.ledgerUseCases.listAccounts(ctx, orgId);
  }

  @Post('accounts')
  @OrgRoles('owner', 'accountant')
  @ApiOperation({ summary: 'Créer un compte SMT (incluant 7C, 7D) — owner/accountant' })
  createAccount(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Body() dto: CreateAccountDto,
  ) {
    return this.ledgerUseCases.createAccount(ctx, {
      id: dto.id,
      organizationId: orgId,
      smtCode: dto.smtCode,
      label: dto.label,
      nature: dto.nature,
    });
  }

  // --- Supports de paiement ---

  @Get('payment-supports')
  @ApiOperation({ summary: 'Lister les supports de paiement (Caisse, Banque, Mobile Money)' })
  listSupports(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
  ) {
    return this.ledgerUseCases.listPaymentSupports(ctx, orgId);
  }

  @Post('payment-supports')
  @OrgRoles('owner')
  @ApiOperation({ summary: 'Créer un support de paiement — owner uniquement' })
  createSupport(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Body() dto: CreatePaymentSupportDto,
  ) {
    return this.ledgerUseCases.createPaymentSupport(ctx, {
      id: dto.id,
      organizationId: orgId,
      name: dto.name,
      type: dto.type,
      allowNegative: dto.allowNegative ?? false,
    });
  }

  @Patch('payment-supports/:supportId')
  @OrgRoles('owner')
  @ApiOperation({
    summary:
      'Modifier ou désactiver (isActive: false) un support de paiement — owner uniquement',
  })
  updateSupport(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Param('supportId') supportId: string,
    @Body() dto: UpdatePaymentSupportDto,
  ) {
    return this.ledgerUseCases.updatePaymentSupport(ctx, orgId, supportId, {
      name: dto.name,
      allowNegative: dto.allowNegative,
      isActive: dto.isActive,
    });
  }

  @Delete('payment-supports/:supportId')
  @OrgRoles('owner')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary:
      'Supprimer logiquement un support de paiement sans écritures — owner uniquement',
  })
  deleteSupport(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Param('supportId') supportId: string,
  ) {
    return this.ledgerUseCases.deletePaymentSupport(ctx, orgId, supportId);
  }

  // --- Exercices & situation d'ouverture ---

  @Get('fiscal-years')
  @ApiOperation({ summary: 'Lister les exercices comptables' })
  listFiscalYears(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
  ) {
    return this.ledgerUseCases.listFiscalYears(ctx, orgId);
  }

  @Post('fiscal-years')
  @ApiOperation({ summary: 'Créer un exercice comptable' })
  createFiscalYear(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Body() dto: CreateFiscalYearDto,
  ) {
    return this.ledgerUseCases.createFiscalYear(ctx, {
      id: dto.id,
      organizationId: orgId,
      label: dto.label,
      startDate: dto.startDate,
      endDate: dto.endDate,
    });
  }

  @Get('fiscal-years/:fyId/opening-balance')
  @ApiOperation({ summary: 'Consulter la situation d’ouverture d’un exercice' })
  getOpeningBalance(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Param('fyId') fyId: string,
  ) {
    return this.ledgerUseCases.getOpeningBalance(ctx, orgId, fyId);
  }

  @Put('fiscal-years/:fyId/opening-balance')
  @OrgRoles('owner', 'accountant')
  @ApiOperation({ summary: 'Définir ou mettre à jour la situation d’ouverture — owner/accountant' })
  upsertOpeningBalance(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Param('fyId') fyId: string,
    @Body() dto: UpsertOpeningBalanceDto,
  ) {
    return this.ledgerUseCases.upsertOpeningBalance(ctx, {
      id: dto.id,
      organizationId: orgId,
      fiscalYearId: fyId,
      openingCapitalXof: dto.openingCapitalXof,
      openingCashBySupport: dto.openingCashBySupport,
      openingStockXof: dto.openingStockXof,
      openingReceivablesXof: dto.openingReceivablesXof,
      openingPayablesXof: dto.openingPayablesXof,
      openingEquipmentXof: dto.openingEquipmentXof,
      openingLoansXof: dto.openingLoansXof,
    });
  }

  // --- Journal & écritures ---

  @Get('transactions')
  @ApiOperation({ summary: 'Lister les écritures du journal' })
  listTransactions(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Query('fiscalYearId') fiscalYearId?: string,
    @Query('paymentSupportId') paymentSupportId?: string,
    @Query('accountId') accountId?: string,
    @Query('direction') direction?: 'in' | 'out',
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return this.ledgerUseCases.listTransactions(ctx, orgId, {
      fiscalYearId,
      paymentSupportId,
      accountId,
      direction,
      fromDate,
      toDate,
    });
  }

  @Post('transactions')
  @ApiOperation({
    summary:
      'Enregistrer une écriture (refuse caisse négative, renvoie une alerte pour les autres soldes négatifs)',
  })
  recordTransaction(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Body() dto: CreateTransactionDto,
  ) {
    return this.ledgerUseCases.recordTransaction(ctx, {
      id: dto.id,
      organizationId: orgId,
      fiscalYearId: dto.fiscalYearId,
      entryDate: dto.entryDate,
      pieceNumber: dto.pieceNumber,
      label: dto.label,
      paymentSupportId: dto.paymentSupportId,
      direction: dto.direction,
      accountId: dto.accountId,
      amountXof: dto.amountXof,
      invoiceId: dto.invoiceId,
      customerId: dto.customerId,
      supplierId: dto.supplierId,
    });
  }

  @Post('transactions/:txId/reverse')
  @OrgRoles('owner', 'accountant')
  @ApiOperation({
    summary: 'Annuler une écriture validée en créant une écriture inverse liée — owner/accountant',
  })
  reverseTransaction(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Param('txId') txId: string,
    @Body() dto: ReverseTransactionDto,
  ) {
    return this.ledgerUseCases.reverseTransaction(
      ctx,
      orgId,
      txId,
      dto.reversalId,
      dto.reason,
    );
  }

  // --- Transferts ---

  @Get('transfers')
  @ApiOperation({ summary: 'Lister les transferts entre supports' })
  listTransfers(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Query('fiscalYearId') fiscalYearId?: string,
  ) {
    return this.ledgerUseCases.listTransfers(ctx, orgId, fiscalYearId);
  }

  @Post('transfers')
  @OrgRoles('owner', 'accountant')
  @ApiOperation({ summary: 'Créer un transfert entre deux supports (2 écritures liées hors résultat) — owner/accountant' })
  recordTransfer(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Body() dto: CreateTransferDto,
  ) {
    return this.ledgerUseCases.recordTransfer(ctx, {
      id: dto.id,
      organizationId: orgId,
      fiscalYearId: dto.fiscalYearId,
      transferDate: dto.transferDate,
      fromSupportId: dto.fromSupportId,
      toSupportId: dto.toSupportId,
      amountXof: dto.amountXof,
      label: dto.label,
      outTransactionId: dto.outTransactionId,
      inTransactionId: dto.inTransactionId,
      transferAccountId: dto.transferAccountId,
    });
  }

  // --- Inventaire & Calcul SMT officiel ---

  @Get('fiscal-years/:fyId/inventory')
  @ApiOperation({ summary: 'Consulter l’inventaire de clôture' })
  getInventory(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Param('fyId') fyId: string,
  ) {
    return this.ledgerUseCases.getInventory(ctx, orgId, fyId);
  }

  @Put('fiscal-years/:fyId/inventory')
  @OrgRoles('owner', 'accountant')
  @ApiOperation({ summary: 'Enregistrer / mettre à jour l’inventaire de clôture — owner/accountant' })
  upsertInventory(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Param('fyId') fyId: string,
    @Body() dto: UpsertInventoryDto,
  ) {
    return this.ledgerUseCases.upsertInventory(ctx, {
      id: dto.id,
      organizationId: orgId,
      fiscalYearId: fyId,
      inventoryDate: dto.inventoryDate,
      closingStockXof: dto.closingStockXof,
      closingReceivablesXof: dto.closingReceivablesXof,
      closingPayablesXof: dto.closingPayablesXof,
      closingEquipmentXof: dto.closingEquipmentXof,
      depreciationXof: dto.depreciationXof,
      closingLoansXof: dto.closingLoansXof,
      notes: dto.notes,
    });
  }

  @Get('fiscal-years/:fyId/summary')
  @OrgRoles('owner', 'accountant')
  @ApiOperation({
    summary:
      'Calcul SMT officiel : recettes, dépenses, trésorerie, résultat net, avoir net, actif net du bilan et écart — owner/accountant',
  })
  getSummary(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Param('fyId') fyId: string,
  ) {
    return this.ledgerUseCases.getFiscalYearSummary(ctx, orgId, fyId);
  }

  @Get('fiscal-years/:fyId/monthly-summary')
  @OrgRoles('owner', 'accountant')
  @ApiOperation({
    summary:
      'Tableau de bord mensuel SMT : évolution mois par mois, comparaison M vs M-1, répartition par compte SMT et support de paiement — owner/accountant',
  })
  @ApiQuery({
    name: 'month',
    required: false,
    example: '2026-12',
    description: 'Mois détaillé au format YYYY-MM (par défaut : dernier mois actif)',
  })
  getMonthlySummary(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Param('fyId') fyId: string,
    @Query('month') month?: string,
  ) {
    return this.ledgerUseCases.getFiscalYearMonthlySummary(
      ctx,
      orgId,
      fyId,
      month,
    );
  }

  @Post('fiscal-years/:fyId/close')
  @OrgRoles('owner', 'accountant')
  @ApiOperation({
    summary:
      'Clôturer un exercice : exige sync complète et écart de bilan nul, verrouille l’exercice et crée l’ouverture de N+1 — owner/accountant',
  })
  closeFiscalYear(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Param('fyId') fyId: string,
    @Body() dto: CloseFiscalYearDto,
  ) {
    return this.closingAndExportUseCases.closeFiscalYear(ctx, {
      organizationId: orgId,
      fiscalYearId: fyId,
      allOfflineOperationsSynced: dto.allOfflineOperationsSynced,
      nextFiscalYearId: dto.nextFiscalYearId,
      nextOpeningBalanceId: dto.nextOpeningBalanceId,
      nextFiscalYearLabel: dto.nextFiscalYearLabel,
      nextStartDate: dto.nextStartDate,
      nextEndDate: dto.nextEndDate,
    });
  }

  @Get('fiscal-years/:fyId/export')
  @ApiOperation({
    summary:
      'Exporter un exercice (JSON ou CSV Excel UTF-8). Autorisé même si abonnement expiré ou compte suspendu/archivé.',
  })
  @ApiQuery({ name: 'format', required: false, enum: ['json', 'csv'] })
  async exportFiscalYear(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Param('fyId') fyId: string,
    @Query('format') format: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    if (format === 'csv') {
      const csv = await this.closingAndExportUseCases.exportCsv(
        ctx,
        orgId,
        fyId,
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${csv.filename}"`,
      );
      res.send(csv.content);
      return;
    }

    const json = await this.closingAndExportUseCases.exportJson(
      ctx,
      orgId,
      fyId,
    );
    res.json(json);
  }
}
