import { Injectable } from '@nestjs/common';
import type {
  Attachment,
  AttachmentsRepositoryPort,
  CreateAttachmentMetadataInput,
  SignedUploadUrlResult,
} from '../../../application/ports/attachments.repository.js';
import type { UserRequestContext } from '../../../application/ports/organization.repository.js';
import { DomainError } from '../../../domain/common/domain-error.js';
import {
  SupabaseServiceClient,
  SupabaseUserClientFactory,
} from '../supabase-clients.js';

interface AttachmentRow {
  id: string;
  organization_id: string;
  entity_type: string;
  entity_id: string;
  storage_bucket: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  uploaded_by: string | null;
  created_at: string;
  updated_at: string;
  version: number;
  deleted_at: string | null;
}

@Injectable()
export class SupabaseAttachmentsRepository
  implements AttachmentsRepositoryPort
{
  constructor(
    private readonly userClientFactory: SupabaseUserClientFactory,
    private readonly serviceClient: SupabaseServiceClient,
  ) {}

  async createMetadata(
    ctx: UserRequestContext,
    input: CreateAttachmentMetadataInput,
  ): Promise<Attachment> {
    const client = this.userClientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('attachments')
      .insert({
        id: input.id,
        organization_id: input.organizationId,
        entity_type: input.entityType,
        entity_id: input.entityId,
        storage_bucket: input.storageBucket,
        storage_path: input.storagePath,
        file_name: input.fileName,
        mime_type: input.mimeType,
        size_bytes: input.sizeBytes,
        uploaded_by: ctx.userId,
      })
      .select('*')
      .single<AttachmentRow>();

    if (error || !data) {
      throw new DomainError(
        'FORBIDDEN',
        error?.message ?? 'Impossible d’enregistrer la pièce justificative.',
      );
    }
    return this.mapRow(data);
  }

  async list(
    ctx: UserRequestContext,
    organizationId: string,
    entityType?: string,
    entityId?: string,
  ): Promise<Attachment[]> {
    const client = this.userClientFactory.createForUser(ctx.accessToken);
    let query = client
      .from('attachments')
      .select('*')
      .eq('organization_id', organizationId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false });

    if (entityType) query = query.eq('entity_type', entityType);
    if (entityId) query = query.eq('entity_id', entityId);

    const { data, error } = await query.returns<AttachmentRow[]>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return (data ?? []).map((r) => this.mapRow(r));
  }

  async findById(
    ctx: UserRequestContext,
    organizationId: string,
    attachmentId: string,
  ): Promise<Attachment | null> {
    const client = this.userClientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('attachments')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('id', attachmentId)
      .is('deleted_at', null)
      .maybeSingle<AttachmentRow>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return data ? this.mapRow(data) : null;
  }

  async softDelete(
    ctx: UserRequestContext,
    organizationId: string,
    attachmentId: string,
  ): Promise<void> {
    const client = this.userClientFactory.createForUser(ctx.accessToken);
    const { error } = await client
      .from('attachments')
      .update({ deleted_at: new Date().toISOString() })
      .eq('organization_id', organizationId)
      .eq('id', attachmentId);
    if (error) throw new DomainError('FORBIDDEN', error.message);
  }

  async createSignedUploadUrl(
    bucket: string,
    storagePath: string,
  ): Promise<SignedUploadUrlResult> {
    const storage = this.serviceClient.getClient().storage;
    // Crée le bucket privé automatiquement s'il n'existe pas encore
    await storage.createBucket(bucket, { public: false }).catch(() => undefined);

    const { data, error } = await storage
      .from(bucket)
      .createSignedUploadUrl(storagePath);

    if (error || !data) {
      throw new DomainError(
        'EXTERNAL_SERVICE_ERROR',
        error?.message ?? 'Impossible de générer l’URL d’upload.',
      );
    }

    return {
      signedUrl: data.signedUrl,
      token: data.token,
      path: data.path,
    };
  }

  async createSignedDownloadUrl(
    bucket: string,
    storagePath: string,
    expiresInSeconds: number,
  ): Promise<string> {
    const { data, error } = await this.serviceClient
      .getClient()
      .storage.from(bucket)
      .createSignedUrl(storagePath, expiresInSeconds);

    if (error || !data) {
      throw new DomainError(
        'EXTERNAL_SERVICE_ERROR',
        error?.message ?? 'Impossible de générer l’URL de téléchargement.',
      );
    }
    return data.signedUrl;
  }

  private mapRow(r: AttachmentRow): Attachment {
    return {
      id: r.id,
      organizationId: r.organization_id,
      entityType: r.entity_type,
      entityId: r.entity_id,
      storageBucket: r.storage_bucket,
      storagePath: r.storage_path,
      fileName: r.file_name,
      mimeType: r.mime_type,
      sizeBytes: Number(r.size_bytes),
      uploadedBy: r.uploaded_by,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      version: r.version,
      deletedAt: r.deleted_at,
    };
  }
}
