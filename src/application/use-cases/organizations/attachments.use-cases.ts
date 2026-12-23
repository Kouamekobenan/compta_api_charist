import { DomainError } from '../../../domain/common/domain-error.js';
import { assertValidUuid } from '../../../domain/common/uuid.js';
import {
  ALLOWED_ATTACHMENT_ENTITY_TYPES,
  ALLOWED_ATTACHMENT_MIME_TYPES,
  type Attachment,
  type AttachmentsRepositoryPort,
  MAX_ATTACHMENT_SIZE_BYTES,
} from '../../ports/attachments.repository.js';
import type { UserRequestContext } from '../../ports/organization.repository.js';

export interface RequestUploadUrlInput {
  id: string;
  organizationId: string;
  entityType: string;
  entityId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

export class AttachmentsUseCases {
  private readonly bucket = 'attachments';

  constructor(private readonly repo: AttachmentsRepositoryPort) {}

  async requestUploadUrl(
    ctx: UserRequestContext,
    input: RequestUploadUrlInput,
  ): Promise<{
    attachment: Attachment;
    uploadUrl: string;
    token: string;
    storagePath: string;
  }> {
    const id = assertValidUuid(input.id, 'id');
    const organizationId = assertValidUuid(
      input.organizationId,
      'organizationId',
    );
    const entityId = assertValidUuid(input.entityId, 'entityId');

    if (
      !ALLOWED_ATTACHMENT_ENTITY_TYPES.includes(
        input.entityType as (typeof ALLOWED_ATTACHMENT_ENTITY_TYPES)[number],
      )
    ) {
      throw new DomainError(
        'VALIDATION_ERROR',
        `Type d'entité non autorisé pour pièce jointe : ${input.entityType}.`,
      );
    }

    const mimeType = input.mimeType.trim().toLowerCase();
    if (
      !ALLOWED_ATTACHMENT_MIME_TYPES.includes(
        mimeType as (typeof ALLOWED_ATTACHMENT_MIME_TYPES)[number],
      )
    ) {
      throw new DomainError(
        'VALIDATION_ERROR',
        `Format de fichier non autorisé (${mimeType}). Formats acceptés : JPEG, PNG, WEBP, PDF.`,
      );
    }

    if (
      !Number.isInteger(input.sizeBytes) ||
      input.sizeBytes <= 0 ||
      input.sizeBytes > MAX_ATTACHMENT_SIZE_BYTES
    ) {
      throw new DomainError(
        'VALIDATION_ERROR',
        `Taille de fichier invalide (maximum ${MAX_ATTACHMENT_SIZE_BYTES / (1024 * 1024)} Mo).`,
      );
    }

    const safeFileName = input.fileName
      .replace(/^.*[\\/]/, '')
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .slice(0, 120);

    if (!safeFileName) {
      throw new DomainError('VALIDATION_ERROR', 'Nom de fichier invalide.');
    }

    const storagePath = `${organizationId}/${input.entityType}/${entityId}/${id}_${safeFileName}`;

    // 1. Insère la métadonnée sous RLS utilisateur (bloque admin & non-membres & abonnements expirés)
    const attachment = await this.repo.createMetadata(ctx, {
      id,
      organizationId,
      entityType: input.entityType,
      entityId,
      storageBucket: this.bucket,
      storagePath,
      fileName: safeFileName,
      mimeType,
      sizeBytes: input.sizeBytes,
    });

    // 2. Génère l'URL signée d'upload Supabase Storage
    const signed = await this.repo.createSignedUploadUrl(
      this.bucket,
      storagePath,
    );

    return {
      attachment,
      uploadUrl: signed.signedUrl,
      token: signed.token,
      storagePath: signed.path,
    };
  }

  list(
    ctx: UserRequestContext,
    organizationId: string,
    entityType?: string,
    entityId?: string,
  ): Promise<Attachment[]> {
    return this.repo.list(
      ctx,
      assertValidUuid(organizationId, 'organizationId'),
      entityType,
      entityId ? assertValidUuid(entityId, 'entityId') : undefined,
    );
  }

  async getDownloadUrl(
    ctx: UserRequestContext,
    organizationId: string,
    attachmentId: string,
  ): Promise<{ attachment: Attachment; downloadUrl: string; expiresInSeconds: number }> {
    const validOrgId = assertValidUuid(organizationId, 'organizationId');
    const validAttId = assertValidUuid(attachmentId, 'attachmentId');

    // Vérifie la visibilité RLS avant de signer l'URL de téléchargement
    const attachment = await this.repo.findById(ctx, validOrgId, validAttId);
    if (!attachment) {
      throw new DomainError(
        'NOT_FOUND',
        'Pièce justificative introuvable ou accès refusé.',
      );
    }

    const expiresInSeconds = 300;
    const downloadUrl = await this.repo.createSignedDownloadUrl(
      attachment.storageBucket,
      attachment.storagePath,
      expiresInSeconds,
    );

    return { attachment, downloadUrl, expiresInSeconds };
  }

  softDelete(
    ctx: UserRequestContext,
    organizationId: string,
    attachmentId: string,
  ): Promise<void> {
    return this.repo.softDelete(
      ctx,
      assertValidUuid(organizationId, 'organizationId'),
      assertValidUuid(attachmentId, 'attachmentId'),
    );
  }
}
