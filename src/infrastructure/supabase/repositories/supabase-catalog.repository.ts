import { Injectable } from '@nestjs/common';
import type {
  CatalogRepositoryPort,
  CreatePartyInput,
  CreateProductInput,
  CreateStockMovementInput,
} from '../../../application/ports/catalog.repository.js';
import type { UserRequestContext } from '../../../application/ports/organization.repository.js';
import { DomainError } from '../../../domain/common/domain-error.js';
import type {
  Customer,
  Product,
  StockMovement,
  Supplier,
} from '../../../domain/entities/commercial.entities.js';
import { SupabaseUserClientFactory } from '../supabase-clients.js';

interface ProductRow {
  id: string;
  organization_id: string;
  sku: string | null;
  name: string;
  unit: string;
  sale_price_xof: number;
  purchase_price_xof: number;
  current_stock: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  version: number;
  deleted_at: string | null;
}

interface StockMovementRow {
  id: string;
  organization_id: string;
  product_id: string;
  movement_date: string;
  type: StockMovement['type'];
  quantity: number;
  unit_cost_xof: number;
  reference_type: string | null;
  reference_id: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  version: number;
  deleted_at: string | null;
}

interface PartyRow {
  id: string;
  organization_id: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  tax_id: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  version: number;
  deleted_at: string | null;
}

@Injectable()
export class SupabaseCatalogRepository implements CatalogRepositoryPort {
  constructor(private readonly clientFactory: SupabaseUserClientFactory) {}

  async listProducts(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<Product[]> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('products')
      .select('*')
      .eq('organization_id', organizationId)
      .is('deleted_at', null)
      .order('name', { ascending: true })
      .returns<ProductRow[]>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return (data ?? []).map((r) => this.mapProduct(r));
  }

  async createProduct(
    ctx: UserRequestContext,
    input: CreateProductInput,
  ): Promise<Product> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('products')
      .insert({
        id: input.id,
        organization_id: input.organizationId,
        sku: input.sku ?? null,
        name: input.name,
        unit: input.unit ?? 'unité',
        sale_price_xof: input.salePriceXof,
        purchase_price_xof: input.purchasePriceXof,
      })
      .select('*')
      .single<ProductRow>();
    if (error || !data) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        error?.message ?? 'Impossible de créer le produit.',
      );
    }
    return this.mapProduct(data);
  }

  async softDeleteProduct(
    ctx: UserRequestContext,
    organizationId: string,
    productId: string,
  ): Promise<void> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { error } = await client
      .from('products')
      .update({ deleted_at: new Date().toISOString() })
      .eq('organization_id', organizationId)
      .eq('id', productId);
    if (error) throw new DomainError('FORBIDDEN', error.message);
  }

  async listStockMovements(
    ctx: UserRequestContext,
    organizationId: string,
    productId?: string,
  ): Promise<StockMovement[]> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    let query = client
      .from('stock_movements')
      .select('*')
      .eq('organization_id', organizationId)
      .is('deleted_at', null)
      .order('movement_date', { ascending: false });
    if (productId) {
      query = query.eq('product_id', productId);
    }
    const { data, error } = await query.returns<StockMovementRow[]>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return (data ?? []).map((r) => this.mapMovement(r));
  }

  async recordStockMovement(
    ctx: UserRequestContext,
    input: CreateStockMovementInput,
  ): Promise<StockMovement> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('stock_movements')
      .insert({
        id: input.id,
        organization_id: input.organizationId,
        product_id: input.productId,
        movement_date: input.movementDate,
        type: input.type,
        quantity: input.quantity,
        unit_cost_xof: input.unitCostXof,
        reference_type: input.referenceType ?? null,
        reference_id: input.referenceId ?? null,
        notes: input.notes ?? null,
      })
      .select('*')
      .single<StockMovementRow>();

    if (error || !data) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        error?.message ?? 'Impossible d’enregistrer le mouvement de stock.',
      );
    }

    // Met à jour le stock courant du produit
    const { data: prod } = await client
      .from('products')
      .select('current_stock')
      .eq('organization_id', input.organizationId)
      .eq('id', input.productId)
      .single<{ current_stock: number }>();

    if (prod) {
      const delta =
        input.type === 'out' ? -Math.abs(input.quantity) : input.quantity;
      await client
        .from('products')
        .update({ current_stock: Number(prod.current_stock) + delta })
        .eq('organization_id', input.organizationId)
        .eq('id', input.productId);
    }

    return this.mapMovement(data);
  }

  async listCustomers(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<Customer[]> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('customers')
      .select('*')
      .eq('organization_id', organizationId)
      .is('deleted_at', null)
      .order('name', { ascending: true })
      .returns<PartyRow[]>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return (data ?? []).map((r) => this.mapParty(r));
  }

  async createCustomer(
    ctx: UserRequestContext,
    input: CreatePartyInput,
  ): Promise<Customer> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('customers')
      .insert({
        id: input.id,
        organization_id: input.organizationId,
        name: input.name,
        phone: input.phone ?? null,
        email: input.email ?? null,
        address: input.address ?? null,
        tax_id: input.taxId ?? null,
        notes: input.notes ?? null,
      })
      .select('*')
      .single<PartyRow>();
    if (error || !data) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        error?.message ?? 'Impossible de créer le client.',
      );
    }
    return this.mapParty(data);
  }

  async listSuppliers(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<Supplier[]> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('suppliers')
      .select('*')
      .eq('organization_id', organizationId)
      .is('deleted_at', null)
      .order('name', { ascending: true })
      .returns<PartyRow[]>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return (data ?? []).map((r) => this.mapParty(r));
  }

  async createSupplier(
    ctx: UserRequestContext,
    input: CreatePartyInput,
  ): Promise<Supplier> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('suppliers')
      .insert({
        id: input.id,
        organization_id: input.organizationId,
        name: input.name,
        phone: input.phone ?? null,
        email: input.email ?? null,
        address: input.address ?? null,
        tax_id: input.taxId ?? null,
        notes: input.notes ?? null,
      })
      .select('*')
      .single<PartyRow>();
    if (error || !data) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        error?.message ?? 'Impossible de créer le fournisseur.',
      );
    }
    return this.mapParty(data);
  }

  private mapProduct(r: ProductRow): Product {
    return {
      id: r.id,
      organizationId: r.organization_id,
      sku: r.sku,
      name: r.name,
      unit: r.unit,
      salePriceXof: Number(r.sale_price_xof),
      purchasePriceXof: Number(r.purchase_price_xof),
      currentStock: Number(r.current_stock),
      isActive: r.is_active,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      version: r.version,
      deletedAt: r.deleted_at,
    };
  }

  private mapMovement(r: StockMovementRow): StockMovement {
    return {
      id: r.id,
      organizationId: r.organization_id,
      productId: r.product_id,
      movementDate: r.movement_date,
      type: r.type,
      quantity: Number(r.quantity),
      unitCostXof: Number(r.unit_cost_xof),
      referenceType: r.reference_type,
      referenceId: r.reference_id,
      notes: r.notes,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      version: r.version,
      deletedAt: r.deleted_at,
    };
  }

  private mapParty(r: PartyRow): Customer {
    return {
      id: r.id,
      organizationId: r.organization_id,
      name: r.name,
      phone: r.phone,
      email: r.email,
      address: r.address,
      taxId: r.tax_id,
      notes: r.notes,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      version: r.version,
      deletedAt: r.deleted_at,
    };
  }
}
