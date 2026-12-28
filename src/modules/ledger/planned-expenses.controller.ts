import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type { UserRequestContext } from '../../application/ports/organization.repository.js';
import {
  type PlannedExpensePeriodFilter,
  PlannedExpenseUseCases,
} from '../../application/use-cases/ledger/planned-expense.use-cases.js';
import type { PlannedExpenseStatus } from '../../domain/entities/planned-expense.entity.js';
import { CurrentUserContext } from '../../presentation/decorators/current-user.decorator.js';
import { OrganizationRoleGuard } from '../../presentation/guards/organization-role.guard.js';
import { SupabaseJwtGuard } from '../../presentation/guards/supabase-jwt.guard.js';
import {
  ConfirmPlannedExpenseDto,
  CreatePlannedExpenseDto,
  UpdatePlannedExpenseDto,
} from './planned-expenses.dto.js';

@ApiTags('planned-expenses')
@ApiBearerAuth('supabase-jwt')
@UseGuards(SupabaseJwtGuard, OrganizationRoleGuard)
@Controller('organizations/:orgId')
export class PlannedExpensesController {
  constructor(
    private readonly plannedExpenseUseCases: PlannedExpenseUseCases,
  ) {}

  @Get('planned-expenses')
  @ApiOperation({
    summary:
      'Lister les dépenses prévisionnelles (filtres : today, week, month, overdue, all)',
  })
  @ApiQuery({
    name: 'period',
    required: false,
    enum: ['today', 'week', 'month', 'overdue', 'all'],
  })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: ['planned', 'confirmed', 'cancelled'],
  })
  list(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Query('fiscalYearId') fiscalYearId?: string,
    @Query('status') status?: PlannedExpenseStatus,
    @Query('period') period?: PlannedExpensePeriodFilter,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return this.plannedExpenseUseCases.list(ctx, orgId, {
      fiscalYearId,
      status,
      period,
      fromDate,
      toDate,
    });
  }

  @Post('planned-expenses')
  @ApiOperation({
    summary:
      'Programmer une dépense prévisionnelle (sans impacter la trésorerie tant qu’elle n’est pas confirmée)',
  })
  create(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Body() dto: CreatePlannedExpenseDto,
  ) {
    return this.plannedExpenseUseCases.create(ctx, {
      id: dto.id,
      organizationId: orgId,
      fiscalYearId: dto.fiscalYearId,
      dueDate: dto.dueDate,
      label: dto.label,
      accountId: dto.accountId,
      paymentSupportId: dto.paymentSupportId,
      supplierId: dto.supplierId,
      plannedAmountXof: dto.plannedAmountXof,
      recurrence: dto.recurrence ?? 'none',
      recurrenceEndDate: dto.recurrenceEndDate,
      notes: dto.notes,
    });
  }

  @Patch('planned-expenses/:id')
  @ApiOperation({
    summary: 'Modifier une dépense prévisionnelle encore en statut planned',
  })
  update(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Param('id') id: string,
    @Body() dto: UpdatePlannedExpenseDto,
  ) {
    return this.plannedExpenseUseCases.update(ctx, orgId, id, {
      dueDate: dto.dueDate,
      label: dto.label,
      accountId: dto.accountId,
      paymentSupportId: dto.paymentSupportId,
      supplierId: dto.supplierId,
      plannedAmountXof: dto.plannedAmountXof,
      recurrence: dto.recurrence,
      recurrenceEndDate: dto.recurrenceEndDate,
      notes: dto.notes,
    });
  }

  @Post('planned-expenses/:id/confirm')
  @ApiOperation({
    summary:
      'Confirmer le paiement réel : crée l’écriture dans transactions (règles SMT), lie transactionId et génère la prochaine échéance si récurrente',
  })
  confirm(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Param('id') id: string,
    @Body() dto: ConfirmPlannedExpenseDto,
  ) {
    return this.plannedExpenseUseCases.confirm(ctx, {
      organizationId: orgId,
      plannedExpenseId: id,
      transactionId: dto.transactionId,
      actualAmountXof: dto.actualAmountXof,
      actualDate: dto.actualDate,
      actualPaymentSupportId: dto.actualPaymentSupportId,
      pieceNumber: dto.pieceNumber,
      label: dto.label,
    });
  }

  @Post('planned-expenses/:id/cancel')
  @ApiOperation({ summary: 'Annuler une dépense prévisionnelle non confirmée' })
  cancel(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Param('id') id: string,
  ) {
    return this.plannedExpenseUseCases.cancel(ctx, orgId, id);
  }

  @Get('fiscal-years/:fyId/planned-expenses/forecast')
  @ApiOperation({
    summary:
      'Trésorerie projetée ("vrai disponible") = trésorerie réelle SMT − dépenses prévues + suivi budgétaire Prévu vs Réel',
  })
  @ApiQuery({ name: 'horizonDays', required: false, example: 30 })
  getForecast(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Param('fyId') fyId: string,
    @Query('horizonDays') horizonRaw?: string,
  ) {
    const horizon = horizonRaw ? Number.parseInt(horizonRaw, 10) : 30;
    return this.plannedExpenseUseCases.getForecast(
      ctx,
      orgId,
      fyId,
      Number.isNaN(horizon) ? 30 : horizon,
    );
  }
}
