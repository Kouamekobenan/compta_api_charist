import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { UserRequestContext } from '../../application/ports/organization.repository.js';
import { CatalogUseCases } from '../../application/use-cases/catalog/catalog.use-cases.js';
import { CurrentUserContext } from '../../presentation/decorators/current-user.decorator.js';
import { SupabaseJwtGuard } from '../../presentation/guards/supabase-jwt.guard.js';
import {
  CreatePartyDto,
  CreateProductDto,
  CreateStockMovementDto,
} from './catalog.dto.js';

@ApiTags('catalog')
@ApiBearerAuth('supabase-jwt')
@UseGuards(SupabaseJwtGuard)
@Controller('organizations/:orgId')
export class CatalogController {
  constructor(private readonly catalogUseCases: CatalogUseCases) {}

  @Get('products')
  @ApiOperation({ summary: 'Lister les produits du catalogue' })
  listProducts(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
  ) {
    return this.catalogUseCases.listProducts(ctx, orgId);
  }

  @Post('products')
  @ApiOperation({ summary: 'Créer un produit' })
  createProduct(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Body() dto: CreateProductDto,
  ) {
    return this.catalogUseCases.createProduct(ctx, {
      id: dto.id,
      organizationId: orgId,
      sku: dto.sku,
      name: dto.name,
      unit: dto.unit,
      salePriceXof: dto.salePriceXof,
      purchasePriceXof: dto.purchasePriceXof,
    });
  }

  @Delete('products/:productId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Supprimer logiquement un produit' })
  deleteProduct(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Param('productId') productId: string,
  ) {
    return this.catalogUseCases.deleteProduct(ctx, orgId, productId);
  }

  @Get('stock-movements')
  @ApiOperation({ summary: 'Lister les mouvements de stock' })
  listStockMovements(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Query('productId') productId?: string,
  ) {
    return this.catalogUseCases.listStockMovements(ctx, orgId, productId);
  }

  @Post('stock-movements')
  @ApiOperation({ summary: 'Enregistrer un mouvement de stock' })
  recordStockMovement(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Body() dto: CreateStockMovementDto,
  ) {
    return this.catalogUseCases.recordStockMovement(ctx, {
      id: dto.id,
      organizationId: orgId,
      productId: dto.productId,
      movementDate: dto.movementDate,
      type: dto.type,
      quantity: dto.quantity,
      unitCostXof: dto.unitCostXof,
      notes: dto.notes,
    });
  }

  @Get('customers')
  @ApiOperation({ summary: 'Lister les clients' })
  listCustomers(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
  ) {
    return this.catalogUseCases.listCustomers(ctx, orgId);
  }

  @Post('customers')
  @ApiOperation({ summary: 'Créer un client' })
  createCustomer(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Body() dto: CreatePartyDto,
  ) {
    return this.catalogUseCases.createCustomer(ctx, {
      id: dto.id,
      organizationId: orgId,
      name: dto.name,
      phone: dto.phone,
      email: dto.email,
      address: dto.address,
      taxId: dto.taxId,
      notes: dto.notes,
    });
  }

  @Get('suppliers')
  @ApiOperation({ summary: 'Lister les fournisseurs' })
  listSuppliers(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
  ) {
    return this.catalogUseCases.listSuppliers(ctx, orgId);
  }

  @Post('suppliers')
  @ApiOperation({ summary: 'Créer un fournisseur' })
  createSupplier(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Body() dto: CreatePartyDto,
  ) {
    return this.catalogUseCases.createSupplier(ctx, {
      id: dto.id,
      organizationId: orgId,
      name: dto.name,
      phone: dto.phone,
      email: dto.email,
      address: dto.address,
      taxId: dto.taxId,
      notes: dto.notes,
    });
  }
}
