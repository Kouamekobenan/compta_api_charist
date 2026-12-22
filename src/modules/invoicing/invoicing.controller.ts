import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { UserRequestContext } from '../../application/ports/organization.repository.js';
import { InvoicingUseCases } from '../../application/use-cases/invoicing/invoicing.use-cases.js';
import { CurrentUserContext } from '../../presentation/decorators/current-user.decorator.js';
import { SupabaseJwtGuard } from '../../presentation/guards/supabase-jwt.guard.js';
import { CreateInvoiceDto, CreateOrderDto } from './invoicing.dto.js';

@ApiTags('invoicing')
@ApiBearerAuth('supabase-jwt')
@UseGuards(SupabaseJwtGuard)
@Controller('organizations/:orgId')
export class InvoicingController {
  constructor(private readonly invoicingUseCases: InvoicingUseCases) {}

  @Get('orders')
  @ApiOperation({ summary: 'Lister les commandes' })
  listOrders(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
  ) {
    return this.invoicingUseCases.listOrders(ctx, orgId);
  }

  @Post('orders')
  @ApiOperation({ summary: 'Créer une commande avec ses lignes' })
  createOrder(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Body() dto: CreateOrderDto,
  ) {
    return this.invoicingUseCases.createOrder(ctx, {
      id: dto.id,
      organizationId: orgId,
      orderNumber: dto.orderNumber,
      customerId: dto.customerId,
      orderDate: dto.orderDate,
      notes: dto.notes,
      lines: dto.lines.map((l) => ({
        id: l.id,
        productId: l.productId,
        label: l.label,
        quantity: l.quantity,
        unitPriceXof: l.unitPriceXof,
        lineTotalXof: Math.round(l.quantity * l.unitPriceXof),
      })),
    });
  }

  @Get('invoices')
  @ApiOperation({ summary: 'Lister les factures' })
  listInvoices(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
  ) {
    return this.invoicingUseCases.listInvoices(ctx, orgId);
  }

  @Post('invoices')
  @ApiOperation({ summary: 'Créer une facture avec ses lignes' })
  createInvoice(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Body() dto: CreateInvoiceDto,
  ) {
    return this.invoicingUseCases.createInvoice(ctx, {
      id: dto.id,
      organizationId: orgId,
      clientTempNumber: dto.clientTempNumber,
      orderId: dto.orderId,
      customerId: dto.customerId,
      customerEmail: dto.customerEmail,
      issueDate: dto.issueDate,
      dueDate: dto.dueDate,
      lines: dto.lines.map((l) => ({
        id: l.id,
        productId: l.productId,
        label: l.label,
        quantity: l.quantity,
        unitPriceXof: l.unitPriceXof,
        lineTotalXof: Math.round(l.quantity * l.unitPriceXof),
      })),
    });
  }

  @Post('invoices/:invoiceId/certify-fne')
  @ApiOperation({
    summary:
      'Certifier une facture via le port CertificationFacture (FNE/RNE DGI — simulateur actif)',
  })
  certifyFne(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Param('invoiceId') invoiceId: string,
  ) {
    return this.invoicingUseCases.certifyInvoiceFne(ctx, orgId, invoiceId);
  }

  @Get('invoices/:invoiceId/fne-status')
  @ApiOperation({ summary: 'Consulter le statut FNE et le journal des échanges DGI' })
  getFneStatus(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Param('invoiceId') invoiceId: string,
  ) {
    return this.invoicingUseCases.getFneStatus(ctx, orgId, invoiceId);
  }
}
