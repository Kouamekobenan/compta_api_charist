import { Injectable } from '@nestjs/common';
import type { UserRequestContext } from '../../../application/ports/organization.repository.js';
import {
  SYNCABLE_ENTITY_TYPES,
  type StoredSyncOperation,
  type SyncableEntityType,
  type SyncOperationInput,
  type SyncOperationResult,
  type SyncPullChange,
  type SyncRepositoryPort,
} from '../../../application/ports/sync.repository.js';
import { DomainError } from '../../../domain/common/domain-error.js';
import { SupabaseUserClientFactory } from '../supabase-clients.js';

interface SyncOpRow {
  operation_id: string;
  status: 'applied' | 'conflict' | 'rejected';
  response_payload: Record<string, unknown>;
}

@Injectable()
export class SupabaseSyncRepository implements SyncRepositoryPort {
  constructor(private readonly clientFactory: SupabaseUserClientFactory) {}

  async findProcessedOperation(
    ctx: UserRequestContext,
    organizationId: string,
    operationId: string,
  ): Promise<StoredSyncOperation | null> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('sync_operations')
      .select('operation_id, status, response_payload')
      .eq('organization_id', organizationId)
      .eq('operation_id', operationId)
      .maybeSingle<SyncOpRow>();

    if (error) {
      throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    }
    if (!data) return null;

    return {
      operationId: data.operation_id,
      status: data.status,
      responsePayload: data.response_payload ?? {},
    };
  }

  async findEntitySnapshot(
    ctx: UserRequestContext,
    organizationId: string,
    entityType: SyncableEntityType,
    entityId: string,
  ): Promise<Record<string, unknown> | null> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from(entityType)
      .select('*')
      .eq('organization_id', organizationId)
      .eq('id', entityId)
      .maybeSingle<Record<string, unknown>>();

    if (error) {
      throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    }
    return data ?? null;
  }

  async allocateInvoiceNumber(
    ctx: UserRequestContext,
    organizationId: string,
    year: number,
  ): Promise<string> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client.rpc('allocate_invoice_number', {
      p_org_id: organizationId,
      p_year: year,
    });

    if (error || typeof data !== 'string') {
      throw new DomainError(
        'EXTERNAL_SERVICE_ERROR',
        error?.message ?? 'Impossible d’allouer un numéro définitif de facture.',
      );
    }
    return data;
  }

  async applyEntityOperation(
    ctx: UserRequestContext,
    organizationId: string,
    operation: SyncOperationInput,
    assignedInvoiceNumber?: string,
  ): Promise<Record<string, unknown>> {
    const client = this.clientFactory.createForUser(ctx.accessToken);

    // Nettoie les champs gérés uniquement par le serveur
    const safePayload: Record<string, unknown> = { ...operation.payload };
    delete safePayload['created_at'];
    delete safePayload['updated_at'];
    delete safePayload['version'];
    delete safePayload['server_recorded_at'];

    if (operation.action === 'create') {
      const insertData: Record<string, unknown> = {
        ...safePayload,
        id: operation.entityId,
        organization_id: organizationId,
      };
      if (assignedInvoiceNumber) {
        insertData['invoice_number'] = assignedInvoiceNumber;
      }

      const { data, error } = await client
        .from(operation.entityType)
        .insert(insertData)
        .select('*')
        .single<Record<string, unknown>>();

      if (error || !data) {
        throw new DomainError(
          'UNPROCESSABLE_ENTITY',
          error?.message ?? `Échec création ${operation.entityType}.`,
        );
      }
      return data;
    }

    if (operation.action === 'update') {
      delete safePayload['id'];
      delete safePayload['organization_id'];

      const { data, error } = await client
        .from(operation.entityType)
        .update(safePayload)
        .eq('organization_id', organizationId)
        .eq('id', operation.entityId)
        .eq('version', operation.baseVersion ?? 1)
        .select('*')
        .single<Record<string, unknown>>();

      if (error || !data) {
        throw new DomainError(
          'CONFLICT',
          error?.message ?? `Conflit lors de la mise à jour ${operation.entityType}.`,
        );
      }
      return data;
    }

    // delete = suppression logique (deleted_at = now())
    const { data, error } = await client
      .from(operation.entityType)
      .update({ deleted_at: new Date().toISOString() })
      .eq('organization_id', organizationId)
      .eq('id', operation.entityId)
      .eq('version', operation.baseVersion ?? 1)
      .select('*')
      .single<Record<string, unknown>>();

    if (error || !data) {
      throw new DomainError(
        'CONFLICT',
        error?.message ?? `Conflit lors de la suppression logique ${operation.entityType}.`,
      );
    }
    return data;
  }

  async recordProcessedOperation(
    ctx: UserRequestContext,
    organizationId: string,
    operation: SyncOperationInput,
    result: SyncOperationResult,
  ): Promise<void> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { error } = await client.from('sync_operations').insert({
      organization_id: organizationId,
      operation_id: operation.operationId,
      user_id: ctx.userId,
      entity_type: operation.entityType,
      entity_id: operation.entityId,
      action: operation.action,
      status: result.status,
      response_payload: {
        serverVersion: result.serverVersion,
        assignedInvoiceNumber: result.assignedInvoiceNumber,
        serverRecord: result.serverRecord,
      },
    });

    if (error) {
      throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    }
  }

  async pullChangesSince(
    ctx: UserRequestContext,
    organizationId: string,
    cursorIso: string,
    limit: number,
  ): Promise<{ changes: SyncPullChange[]; hasMore: boolean }> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const collected: SyncPullChange[] = [];

    // Interroge chaque table métier synchronisable (suppressions logiques incluses !)
    const perTableResults = await Promise.all(
      SYNCABLE_ENTITY_TYPES.map(async (entityType) => {
        const { data, error } = await client
          .from(entityType)
          .select('*')
          .eq('organization_id', organizationId)
          .gt('updated_at', cursorIso)
          .order('updated_at', { ascending: true })
          .limit(limit + 1)
          .returns<Record<string, unknown>[]>();

        if (error) {
          throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
        }

        return (data ?? []).map<SyncPullChange>((row) => ({
          entityType,
          entityId: typeof row['id'] === 'string' ? row['id'] : '',
          version: Number(row['version'] ?? 1),
          updatedAt:
            typeof row['updated_at'] === 'string'
              ? row['updated_at']
              : new Date().toISOString(),
          deletedAt:
            typeof row['deleted_at'] === 'string' ? row['deleted_at'] : null,
          record: row,
        }));
      }),
    );

    for (const tableChanges of perTableResults) {
      collected.push(...tableChanges);
    }

    collected.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));

    const hasMore = collected.length > limit;
    return {
      changes: hasMore ? collected.slice(0, limit) : collected,
      hasMore,
    };
  }
}
