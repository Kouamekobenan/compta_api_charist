import type { UserRequestContext } from './organization.repository.js';

export const ALLOWED_ATTACHMENT_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export const ALLOWED_ATTACHMENT_ENTITY_TYPES = [
  'transaction',
  'invoice',
  'order',
  'inventory',
  'transfer',
] as const;

export const MAX_ATTACHMENT_SIZE_BYTES = 10 * 1024 * 1024; // 10 Mo

export interface Attachment {
  id: string;
  organizationId: string;
  entityType: string;
  entityId: string;
  storageBucket: string;
  storagePath: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
  deletedAt: string | null;
}

export interface CreateAttachmentMetadataInput {
  id: string;
  organizationId: string;
  entityType: string;
  entityId: string;
  storageBucket: string;
  storagePath: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface SignedUploadUrlResult {
  signedUrl: string;
  token: string;
  path: string;
}

export interface AttachmentsRepositoryPort {
  createMetadata(
    ctx: UserRequestContext,
    input: CreateAttachmentMetadataInput,
  ): Promise<Attachment>;
  list(
    ctx: UserRequestContext,
    organizationId: string,
    entityType?: string,
    entityId?: string,
  ): Promise<Attachment[]>;
  findById(
    ctx: UserRequestContext,
    organizationId: string,
    attachmentId: string,
  ): Promise<Attachment | null>;
  softDelete(
    ctx: UserRequestContext,
    organizationId: string,
    attachmentId: string,
  ): Promise<void>;
  createSignedUploadUrl(
    bucket: string,
    storagePath: string,
  ): Promise<SignedUploadUrlResult>;
  createSignedDownloadUrl(
    bucket: string,
    storagePath: string,
    expiresInSeconds: number,
  ): Promise<string>;
}

export const ATTACHMENTS_REPOSITORY_PORT = Symbol(
  'ATTACHMENTS_REPOSITORY_PORT',
);
