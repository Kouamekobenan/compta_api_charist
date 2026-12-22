import { describe, expect, it } from 'vitest';
import type { UserRequestContext } from '../../../src/application/ports/organization.repository.js';
import {
  MAX_SYNC_BATCH_SIZE,
  type StoredSyncOperation,
  type SyncableEntityType,
  type SyncOperationInput,
  type SyncOperationResult,
  type SyncPullChange,
  type SyncRepositoryPort,
} from '../../../src/application/ports/sync.repository.js';
import { SyncUseCases } from '../../../src/application/use-cases/sync/sync.use-cases.js';
import { DomainError } from '../../../src/domain/common/domain-error.js';

class InMemorySyncRepository implements SyncRepositoryPort {
  public readonly entities = new Map<string, Record<string, unknown>>();
  public readonly processedOps = new Map<string, StoredSyncOperation>();
  private invoiceSeq = 0;

  private key(orgId: string, type: SyncableEntityType, id: string) {
    return `${orgId}:${type}:${id}`;
  }

  async findProcessedOperation(
    _ctx: UserRequestContext,
    organizationId: string,
    operationId: string,
  ): Promise<StoredSyncOperation | null> {
    return this.processedOps.get(`${organizationId}:${operationId}`) ?? null;
  }

  async findEntitySnapshot(
    _ctx: UserRequestContext,
    organizationId: string,
    entityType: SyncableEntityType,
    entityId: string,
  ): Promise<Record<string, unknown> | null> {
    return this.entities.get(this.key(organizationId, entityType, entityId)) ?? null;
  }

  async allocateInvoiceNumber(
    _ctx: UserRequestContext,
    _organizationId: string,
    year: number,
  ): Promise<string> {
    this.invoiceSeq += 1;
    return `FAC-${year}-${String(this.invoiceSeq).padStart(5, '0')}`;
  }

  async applyEntityOperation(
    _ctx: UserRequestContext,
    organizationId: string,
    operation: SyncOperationInput,
    assignedInvoiceNumber?: string,
  ): Promise<Record<string, unknown>> {
    const k = this.key(organizationId, operation.entityType, operation.entityId);
    const now = new Date().toISOString();

    if (operation.action === 'create') {
      const record: Record<string, unknown> = {
        ...operation.payload,
        id: operation.entityId,
        organization_id: organizationId,
        version: 1,
        updated_at: now,
        deleted_at: null,
        ...(assignedInvoiceNumber
          ? { invoice_number: assignedInvoiceNumber }
          : {}),
      };
      this.entities.set(k, record);
      return record;
    }

    const existing = this.entities.get(k)!;
    const nextVersion = Number(existing['version'] ?? 1) + 1;
    const updated: Record<string, unknown> =
      operation.action === 'delete'
        ? { ...existing, version: nextVersion, updated_at: now, deleted_at: now }
        : {
            ...existing,
            ...operation.payload,
            version: nextVersion,
            updated_at: now,
          };
    this.entities.set(k, updated);
    return updated;
  }

  async recordProcessedOperation(
    _ctx: UserRequestContext,
    organizationId: string,
    operation: SyncOperationInput,
    result: SyncOperationResult,
  ): Promise<void> {
    this.processedOps.set(`${organizationId}:${operation.operationId}`, {
      operationId: operation.operationId,
      status: result.status,
      responsePayload: {
        serverVersion: result.serverVersion,
        assignedInvoiceNumber: result.assignedInvoiceNumber,
        serverRecord: result.serverRecord,
      },
    });
  }

  async pullChangesSince(
    _ctx: UserRequestContext,
    organizationId: string,
    cursorIso: string,
    limit: number,
  ): Promise<{ changes: SyncPullChange[]; hasMore: boolean }> {
    const changes: SyncPullChange[] = [];
    for (const [k, rec] of this.entities.entries()) {
      if (!k.startsWith(`${organizationId}:`)) continue;
      const updatedAt =
        typeof rec['updated_at'] === 'string' ? rec['updated_at'] : '';
      if (updatedAt > cursorIso) {
        const [, entityType, entityId] = k.split(':') as [
          string,
          SyncableEntityType,
          string,
        ];
        changes.push({
          entityType,
          entityId,
          version: Number(rec['version']),
          updatedAt,
          deletedAt:
            typeof rec['deleted_at'] === 'string' ? rec['deleted_at'] : null,
          record: rec,
        });
      }
    }
    changes.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
    return {
      changes: changes.slice(0, limit),
      hasMore: changes.length > limit,
    };
  }
}

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const CTX: UserRequestContext = {
  userId: '22222222-2222-4222-8222-222222222222',
  accessToken: 'jwt',
  email: 'owner@entreprise.ci',
};

describe('SyncUseCases — Synchronisation hors connexion', () => {
  it('ignore un lot déjà envoyé (idempotence) et renvoie le résultat précédent sans doublon', async () => {
    const repo = new InMemorySyncRepository();
    const useCases = new SyncUseCases(repo);

    const op: SyncOperationInput = {
      operationId: '33333333-3333-4333-8333-333333333331',
      entityType: 'customers',
      entityId: '44444444-4444-4444-8444-444444444441',
      action: 'create',
      payload: { name: 'Client Plateau' },
    };

    const first = await useCases.pushBatch(CTX, ORG_ID, [op]);
    expect(first.results[0].status).toBe('applied');
    expect(first.results[0].idempotentReplay).toBe(false);

    const second = await useCases.pushBatch(CTX, ORG_ID, [op]);
    expect(second.results[0].status).toBe('applied');
    expect(second.results[0].idempotentReplay).toBe(true);
    expect(repo.entities.size).toBe(1);
  });

  it('renvoie 409 CONFLICT avec la version serveur en cas de modification concurrente sans rien écraser', async () => {
    const repo = new InMemorySyncRepository();
    const useCases = new SyncUseCases(repo);

    const customerId = '44444444-4444-4444-8444-444444444442';
    await useCases.pushBatch(CTX, ORG_ID, [
      {
        operationId: '33333333-3333-4333-8333-333333333332',
        entityType: 'customers',
        entityId: customerId,
        action: 'create',
        payload: { name: 'Nom initial' },
      },
    ]);

    // Mise à jour v1 -> v2 réussie
    await useCases.pushBatch(CTX, ORG_ID, [
      {
        operationId: '33333333-3333-4333-8333-333333333333',
        entityType: 'customers',
        entityId: customerId,
        action: 'update',
        baseVersion: 1,
        payload: { name: 'Nom serveur v2' },
      },
    ]);

    // Un autre appareil hors ligne envoie une modification basée sur v1 -> 409 CONFLICT
    await expect(
      useCases.pushBatch(CTX, ORG_ID, [
        {
          operationId: '33333333-3333-4333-8333-333333333334',
          entityType: 'customers',
          entityId: customerId,
          action: 'update',
          baseVersion: 1,
          payload: { name: 'Écrasement concurrent interdit' },
        },
      ]),
    ).rejects.toMatchObject({
      name: 'DomainError',
      code: 'CONFLICT',
    } satisfies Partial<DomainError>);

    // Vérifie que la donnée serveur n'a PAS été écrasée
    const snapshot = await repo.findEntitySnapshot(
      CTX,
      ORG_ID,
      'customers',
      customerId,
    );
    expect(snapshot?.['name']).toBe('Nom serveur v2');
    expect(snapshot?.['version']).toBe(2);
  });

  it('attribue un numéro définitif de facture à la synchronisation', async () => {
    const repo = new InMemorySyncRepository();
    const useCases = new SyncUseCases(repo);

    const res = await useCases.pushBatch(CTX, ORG_ID, [
      {
        operationId: '33333333-3333-4333-8333-333333333335',
        entityType: 'invoices',
        entityId: '55555555-5555-4555-8555-555555555551',
        action: 'create',
        payload: {
          client_temp_number: 'TMP-001',
          issue_date: '2026-12-22',
          total_xof: 150_000,
        },
      },
    ]);

    expect(res.results[0].assignedInvoiceNumber).toBe('FAC-2026-00001');
  });

  it('renvoie les suppressions logiques dans GET /sync/pull et rejette les lots > 100 opérations', async () => {
    const repo = new InMemorySyncRepository();
    const useCases = new SyncUseCases(repo);

    const productId = '66666666-6666-4666-8666-666666666661';
    await useCases.pushBatch(CTX, ORG_ID, [
      {
        operationId: '33333333-3333-4333-8333-333333333336',
        entityType: 'products',
        entityId: productId,
        action: 'create',
        payload: { name: 'Sac de riz 25kg', sale_price_xof: 14_000 },
      },
      {
        operationId: '33333333-3333-4333-8333-333333333337',
        entityType: 'products',
        entityId: productId,
        action: 'delete',
        baseVersion: 1,
        payload: {},
      },
    ]);

    const pulled = await useCases.pullChanges(CTX, ORG_ID);
    expect(pulled.changes).toHaveLength(1);
    expect(pulled.changes[0].deletedAt).not.toBeNull();

    const oversized: SyncOperationInput[] = Array.from(
      { length: MAX_SYNC_BATCH_SIZE + 1 },
      () => ({
        operationId: crypto.randomUUID(),
        entityType: 'customers',
        entityId: crypto.randomUUID(),
        action: 'create',
        payload: { name: 'Test' },
      }),
    );

    await expect(
      useCases.pushBatch(CTX, ORG_ID, oversized),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});
