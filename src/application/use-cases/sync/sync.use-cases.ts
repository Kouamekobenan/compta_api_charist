import { DomainError } from '../../../domain/common/domain-error.js';
import { assertValidUuid } from '../../../domain/common/uuid.js';
import type { UserRequestContext } from '../../ports/organization.repository.js';
import {
  MAX_SYNC_BATCH_SIZE,
  MAX_SYNC_PULL_LIMIT,
  SYNCABLE_ENTITY_TYPES,
  type SyncOperationInput,
  type SyncOperationResult,
  type SyncPullResponse,
  type SyncPushResponse,
  type SyncRepositoryPort,
} from '../../ports/sync.repository.js';

export class SyncUseCases {
  constructor(private readonly syncRepo: SyncRepositoryPort) {}

  async pushBatch(
    ctx: UserRequestContext,
    organizationId: string,
    operations: SyncOperationInput[],
  ): Promise<SyncPushResponse> {
    const validOrgId = assertValidUuid(organizationId, 'organizationId');

    if (!Array.isArray(operations) || operations.length === 0) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Le lot de synchronisation doit contenir au moins une opération.',
      );
    }

    if (operations.length > MAX_SYNC_BATCH_SIZE) {
      throw new DomainError(
        'VALIDATION_ERROR',
        `Lot trop volumineux : maximum ${MAX_SYNC_BATCH_SIZE} opérations par requête (reçu : ${operations.length}).`,
      );
    }

    const results: SyncOperationResult[] = [];
    const conflicts: SyncOperationResult[] = [];

    for (const rawOp of operations) {
      const operationId = assertValidUuid(rawOp.operationId, 'operationId');
      const entityId = assertValidUuid(rawOp.entityId, 'entityId');

      if (!SYNCABLE_ENTITY_TYPES.includes(rawOp.entityType)) {
        throw new DomainError(
          'VALIDATION_ERROR',
          `Type d'entité non synchronisable : ${String(rawOp.entityType)}.`,
        );
      }

      // 1. Idempotence : opération déjà traitée -> renvoie le résultat précédent sans doublon
      const existingOp = await this.syncRepo.findProcessedOperation(
        ctx,
        validOrgId,
        operationId,
      );
      if (existingOp) {
        const prev = existingOp.responsePayload;
        results.push({
          operationId,
          entityType: rawOp.entityType,
          entityId,
          status: existingOp.status,
          idempotentReplay: true,
          serverVersion:
            typeof prev['serverVersion'] === 'number'
              ? prev['serverVersion']
              : undefined,
          assignedInvoiceNumber:
            typeof prev['assignedInvoiceNumber'] === 'string'
              ? prev['assignedInvoiceNumber']
              : undefined,
          serverRecord:
            typeof prev['serverRecord'] === 'object' &&
            prev['serverRecord'] !== null
              ? (prev['serverRecord'] as Record<string, unknown>)
              : undefined,
        });
        continue;
      }

      // 2. Immuabilité des transactions : pas d'update ni de delete physique/logique
      if (
        rawOp.entityType === 'transactions' &&
        (rawOp.action === 'update' || rawOp.action === 'delete')
      ) {
        throw new DomainError(
          'UNPROCESSABLE_ENTITY',
          'Une écriture validée ne peut être modifiée ni supprimée ; créez une écriture inverse liée.',
        );
      }

      const normalizedOp: SyncOperationInput = {
        ...rawOp,
        operationId,
        entityId,
      };

      // 3. Détection de conflit de version sur update / delete (sans rien écraser)
      if (normalizedOp.action === 'update' || normalizedOp.action === 'delete') {
        const snapshot = await this.syncRepo.findEntitySnapshot(
          ctx,
          validOrgId,
          normalizedOp.entityType,
          entityId,
        );

        if (!snapshot) {
          throw new DomainError(
            'NOT_FOUND',
            `Entité ${normalizedOp.entityType}/${entityId} introuvable sur le serveur.`,
          );
        }

        const serverVersion = Number(snapshot['version'] ?? 1);
        if (
          normalizedOp.baseVersion === undefined ||
          normalizedOp.baseVersion !== serverVersion
        ) {
          const conflictResult: SyncOperationResult = {
            operationId,
            entityType: normalizedOp.entityType,
            entityId,
            status: 'conflict',
            idempotentReplay: false,
            serverVersion,
            serverRecord: snapshot,
            errorMessage: `Conflit de version : version client (${String(normalizedOp.baseVersion)}) ≠ version serveur (${serverVersion}).`,
          };
          conflicts.push(conflictResult);
          results.push(conflictResult);
          continue;
        }
      }

      // 4. Numérotation définitive des factures créées hors connexion
      let assignedInvoiceNumber: string | undefined;
      if (
        normalizedOp.entityType === 'invoices' &&
        normalizedOp.action === 'create' &&
        !normalizedOp.payload['invoice_number']
      ) {
        const issueDateRaw = normalizedOp.payload['issue_date'];
        const year =
          typeof issueDateRaw === 'string' && /^\d{4}/.test(issueDateRaw)
            ? Number.parseInt(issueDateRaw.slice(0, 4), 10)
            : new Date().getUTCFullYear();
        assignedInvoiceNumber = await this.syncRepo.allocateInvoiceNumber(
          ctx,
          validOrgId,
          year,
        );
      }

      // 5. Application de l'opération + enregistrement idempotence
      const saved = await this.syncRepo.applyEntityOperation(
        ctx,
        validOrgId,
        normalizedOp,
        assignedInvoiceNumber,
      );

      const appliedResult: SyncOperationResult = {
        operationId,
        entityType: normalizedOp.entityType,
        entityId,
        status: 'applied',
        idempotentReplay: false,
        serverVersion: Number(saved['version'] ?? 1),
        ...(assignedInvoiceNumber ? { assignedInvoiceNumber } : {}),
        serverRecord: saved,
      };

      await this.syncRepo.recordProcessedOperation(
        ctx,
        validOrgId,
        normalizedOp,
        appliedResult,
      );

      results.push(appliedResult);
    }

    // Si au moins un conflit de version est détecté, renvoyer HTTP 409 Conflict avec la version du serveur
    if (conflicts.length > 0) {
      throw new DomainError(
        'CONFLICT',
        `Conflit de version détecté sur ${conflicts.length} opération(s) : aucune donnée n'a été écrasée.`,
        {
          serverTime: new Date().toISOString(),
          conflicts,
          results,
        },
      );
    }

    return {
      serverTime: new Date().toISOString(),
      results,
    };
  }

  async pullChanges(
    ctx: UserRequestContext,
    organizationId: string,
    cursor?: string,
    limit = 200,
  ): Promise<SyncPullResponse> {
    const validOrgId = assertValidUuid(organizationId, 'organizationId');
    const safeLimit = Math.min(Math.max(limit, 1), MAX_SYNC_PULL_LIMIT);

    const cursorIso = cursor && !Number.isNaN(Date.parse(cursor))
      ? new Date(cursor).toISOString()
      : '1970-01-01T00:00:00.000Z';

    const serverTime = new Date().toISOString();
    const { changes, hasMore } = await this.syncRepo.pullChangesSince(
      ctx,
      validOrgId,
      cursorIso,
      safeLimit,
    );

    const nextCursor =
      changes.length > 0
        ? changes[changes.length - 1].updatedAt
        : serverTime;

    return {
      serverTime,
      nextCursor,
      hasMore,
      changes,
    };
  }
}
