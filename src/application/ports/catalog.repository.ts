import type {
  Customer,
  Product,
  StockMovement,
  StockMovementType,
  Supplier,
} from '../../domain/entities/commercial.entities.js';
import type { UserRequestContext } from './organization.repository.js';

export interface CreateProductInput {
  id: string;
  organizationId: string;
  sku?: string | null;
  name: string;
  unit?: string;
  salePriceXof: number;
  purchasePriceXof: number;
}

export interface CreateStockMovementInput {
  id: string;
  organizationId: string;
  productId: string;
  movementDate: string;
  type: StockMovementType;
  quantity: number;
  unitCostXof: number;
  referenceType?: string | null;
  referenceId?: string | null;
  notes?: string | null;
}

export interface CreatePartyInput {
  id: string;
  organizationId: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  taxId?: string | null;
  notes?: string | null;
}

export interface CatalogRepositoryPort {
  listProducts(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<Product[]>;
  createProduct(
    ctx: UserRequestContext,
    input: CreateProductInput,
  ): Promise<Product>;
  softDeleteProduct(
    ctx: UserRequestContext,
    organizationId: string,
    productId: string,
  ): Promise<void>;

  listStockMovements(
    ctx: UserRequestContext,
    organizationId: string,
    productId?: string,
  ): Promise<StockMovement[]>;
  recordStockMovement(
    ctx: UserRequestContext,
    input: CreateStockMovementInput,
  ): Promise<StockMovement>;

  listCustomers(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<Customer[]>;
  createCustomer(
    ctx: UserRequestContext,
    input: CreatePartyInput,
  ): Promise<Customer>;

  listSuppliers(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<Supplier[]>;
  createSupplier(
    ctx: UserRequestContext,
    input: CreatePartyInput,
  ): Promise<Supplier>;
}

export const CATALOG_REPOSITORY_PORT = Symbol('CATALOG_REPOSITORY_PORT');
