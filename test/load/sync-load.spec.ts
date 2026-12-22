import { describe, expect, it } from 'vitest';
import type { UserRequestContext } from '../../src/application/ports/organization.repository.js';
import {
  MAX_SYNC_BATCH_SIZE,
  type StoredSyncOperation,
  type SyncableEntityType,
  type SyncOperationInput,
  type SyncOperationResult,
  type SyncPullChange,
  type SyncRepositoryPort,
} from '../../src/application/ports/sync.repository.js';
import { SyncUseCases } from '../../src/application/use-cases/sync/sync.use-cases.js';

class LoadTestSyncRepository implements SyncRepositoryPort {
  public readonly entities = new Map<string, Record<string, unknown>>();
  public readonly processed = new Map<string, StoredSyncOperation>();
  private seq = 0;

  async findProcessedOperation(
    _ctx: UserRequestContext,
    orgId: string,
    opId: string,
  ) {
    return this.processed.get(`${orgId}:${opId}`) ?? null;
  }

  async findEntitySnapshot(
    _ctx: UserRequestContext,
    orgId: string,
    type: SyncableEntityType,
    id: string,
  ) {
    return this.entities.get(`${orgId}:${type}:${id}`) ?? null;
  }

  async allocateInvoiceNumber(_ctx: UserRequestContext, _orgId: string, year: number) {
    this.seq += 1;
    return `FAC-${year}-${String(this.seq).padStart(5, '0')}`;
  }

  async applyEntityOperation(
    _ctx: UserRequestContext,
    orgId: string,
    op: SyncOperationInput,
    invoiceNo?: string,
  ) {
    const rec: Record<string, unknown> = {
      ...op.payload,
      id: op.entityId,
      version: 1,
      updated_at: new Date().toISOString(),
      deleted_at: null,
      ...(invoiceNo ? { invoice_number: invoiceNo } : {}),
    };
    this.entities.set(`${orgId}:${op.entityType}:${op.entityId}`, rec);
    return rec;
  }

  async recordProcessedOperation(
    _ctx: UserRequestContext,
    orgId: string,
    op: SyncOperationInput,
    res: SyncOperationResult,
  ) {
    this.processed.set(`${orgId}:${op.operationId}`, {
      operationId: op.operationId,
      status: res.status,
      responsePayload: {
        serverVersion: res.serverVersion,
        assignedInvoiceNumber: res.assignedInvoiceNumber,
      },
    });
  }

  async pullChangesSince(
    _ctx: UserRequestContext,
    _orgId: string,
    _cursorIso: string,
    limit: number,
  ): Promise<{ changes: SyncPullChange[]; hasMore: boolean }> {
    return { changes: [], hasMore: limit < 0 };
  }
}

describe('Test de charge — Synchronisation hors connexion', () => {
  it('traite 20 lots de 100 opérations (2 000 ops + 500 replays idempotents) sous 1 seconde sans aucun doublon', async () => {
    const repo = new LoadTestSyncRepository();
    const useCases = new SyncUseCases(repo);
    const orgId = crypto.randomUUID();
    const ctx: UserRequestContext = {
      userId: crypto.randomUUID(),
      accessToken: 'jwt',
      email: 'load@entreprise.ci',
    };

    const batches: SyncOperationInput[][] = Array.from({ length: 20 }, () =>
      Array.from({ length: MAX_SYNC_BATCH_SIZE }, (_, idx) => ({
        operationId: crypto.randomUUID(),
        entityType: idx % 5 === 0 ? 'invoices' : 'transactions',
        entityId: crypto.randomUUID(),
        action: 'create',
        payload:
          idx % 5 === 0
            ? { issue_date: '2026-12-22', total_xof: 25_000 }
            : { entry_date: '2026-12-22', amount_xof: 10_000, label: 'Vente' },
      })),
    );

    const start = performance.now();

    // Exécution des 20 lots (2 000 opérations)
    for (const batch of batches) {
      const res = await useCases.pushBatch(ctx, orgId, batch);
      expect(res.results).toHaveLength(MAX_SYNC_BATCH_SIZE);
    }

    // Rejeu des 5 premiers lots (500 opérations déjà reçues) -> 100% idempotentReplay
    for (let i = 0; i < 5; i++) {
      const replay = await useCases.pushBatch(ctx, orgId, batches[i]);
      expect(replay.results.every((r) => r.idempotentReplay)).toBe(true);
    }

    const elapsedMs = performance.now() - start;

    expect(repo.entities.size).toBe(2_000);
    expect(repo.processed.size).toBe(2_000);
    expect(elapsedMs).toBeLessThan(1_000);
  });
});
