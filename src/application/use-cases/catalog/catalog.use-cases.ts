import { DomainError } from '../../../domain/common/domain-error.js';
import { MoneyXof } from '../../../domain/common/money-xof.js';
import { assertValidUuid } from '../../../domain/common/uuid.js';
import type {
  Customer,
  Product,
  StockMovement,
  Supplier,
} from '../../../domain/entities/commercial.entities.js';
import type {
  CatalogRepositoryPort,
  CreatePartyInput,
  CreateProductInput,
  CreateStockMovementInput,
} from '../../ports/catalog.repository.js';
import type { UserRequestContext } from '../../ports/organization.repository.js';

export class CatalogUseCases {
  constructor(private readonly catalogRepo: CatalogRepositoryPort) {}

  listProducts(ctx: UserRequestContext, orgId: string): Promise<Product[]> {
    return this.catalogRepo.listProducts(
      ctx,
      assertValidUuid(orgId, 'organizationId'),
    );
  }

  createProduct(
    ctx: UserRequestContext,
    input: CreateProductInput,
  ): Promise<Product> {
    const id = assertValidUuid(input.id, 'id');
    const organizationId = assertValidUuid(
      input.organizationId,
      'organizationId',
    );
    MoneyXof.nonNegative(input.salePriceXof);
    MoneyXof.nonNegative(input.purchasePriceXof);
    const name = input.name.trim();
    if (name.length < 2) {
      throw new DomainError('VALIDATION_ERROR', 'Nom du produit trop court.');
    }
    return this.catalogRepo.createProduct(ctx, {
      ...input,
      id,
      organizationId,
      name,
    });
  }

  deleteProduct(
    ctx: UserRequestContext,
    orgId: string,
    productId: string,
  ): Promise<void> {
    return this.catalogRepo.softDeleteProduct(
      ctx,
      assertValidUuid(orgId, 'organizationId'),
      assertValidUuid(productId, 'productId'),
    );
  }

  listStockMovements(
    ctx: UserRequestContext,
    orgId: string,
    productId?: string,
  ): Promise<StockMovement[]> {
    return this.catalogRepo.listStockMovements(
      ctx,
      assertValidUuid(orgId, 'organizationId'),
      productId ? assertValidUuid(productId, 'productId') : undefined,
    );
  }

  recordStockMovement(
    ctx: UserRequestContext,
    input: CreateStockMovementInput,
  ): Promise<StockMovement> {
    const id = assertValidUuid(input.id, 'id');
    const organizationId = assertValidUuid(
      input.organizationId,
      'organizationId',
    );
    const productId = assertValidUuid(input.productId, 'productId');
    MoneyXof.nonNegative(input.unitCostXof);
    if (input.quantity === 0) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'La quantité d’un mouvement de stock ne peut pas être zéro.',
      );
    }
    return this.catalogRepo.recordStockMovement(ctx, {
      ...input,
      id,
      organizationId,
      productId,
    });
  }

  listCustomers(ctx: UserRequestContext, orgId: string): Promise<Customer[]> {
    return this.catalogRepo.listCustomers(
      ctx,
      assertValidUuid(orgId, 'organizationId'),
    );
  }

  createCustomer(
    ctx: UserRequestContext,
    input: CreatePartyInput,
  ): Promise<Customer> {
    return this.catalogRepo.createCustomer(ctx, {
      ...input,
      id: assertValidUuid(input.id, 'id'),
      organizationId: assertValidUuid(input.organizationId, 'organizationId'),
      name: input.name.trim(),
    });
  }

  listSuppliers(ctx: UserRequestContext, orgId: string): Promise<Supplier[]> {
    return this.catalogRepo.listSuppliers(
      ctx,
      assertValidUuid(orgId, 'organizationId'),
    );
  }

  createSupplier(
    ctx: UserRequestContext,
    input: CreatePartyInput,
  ): Promise<Supplier> {
    return this.catalogRepo.createSupplier(ctx, {
      ...input,
      id: assertValidUuid(input.id, 'id'),
      organizationId: assertValidUuid(input.organizationId, 'organizationId'),
      name: input.name.trim(),
    });
  }
}
