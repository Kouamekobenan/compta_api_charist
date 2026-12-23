import { describe, expect, it, vi } from 'vitest';
import {
  type Attachment,
  type AttachmentsRepositoryPort,
  type CreateAttachmentMetadataInput,
  MAX_ATTACHMENT_SIZE_BYTES,
} from '../../../src/application/ports/attachments.repository.js';
import type { UserRequestContext } from '../../../src/application/ports/organization.repository.js';
import { AttachmentsUseCases } from '../../../src/application/use-cases/organizations/attachments.use-cases.js';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const TX_ID = '22222222-2222-4222-8222-222222222222';
const ATT_ID = '33333333-3333-4333-8333-333333333333';
const CTX: UserRequestContext = {
  userId: '44444444-4444-4444-8444-444444444444',
  accessToken: 'jwt',
  email: 'owner@entreprise.ci',
};

function createHarness() {
  const createMetadataMock = vi
    .fn()
    .mockImplementation(
      async (
        _ctx: UserRequestContext,
        input: CreateAttachmentMetadataInput,
      ): Promise<Attachment> => ({
        ...input,
        uploadedBy: CTX.userId,
        createdAt: '2026-12-23T10:00:00Z',
        updatedAt: '2026-12-23T10:00:00Z',
        version: 1,
        deletedAt: null,
      }),
    );

  const createSignedUploadUrlMock = vi.fn().mockResolvedValue({
    signedUrl: 'https://storage.supabase.co/upload/signed',
    token: 'upload-token',
    path: `${ORG_ID}/transaction/${TX_ID}/${ATT_ID}_recu.pdf`,
  });

  const createSignedDownloadUrlMock = vi
    .fn()
    .mockResolvedValue('https://storage.supabase.co/download/signed');

  const repo: AttachmentsRepositoryPort = {
    createMetadata: createMetadataMock,
    list: vi.fn().mockResolvedValue([]),
    findById: vi.fn().mockResolvedValue({
      id: ATT_ID,
      organizationId: ORG_ID,
      entityType: 'transaction',
      entityId: TX_ID,
      storageBucket: 'attachments',
      storagePath: `${ORG_ID}/transaction/${TX_ID}/${ATT_ID}_recu.pdf`,
      fileName: 'recu.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 120_000,
      uploadedBy: CTX.userId,
      createdAt: '2026-12-23T10:00:00Z',
      updatedAt: '2026-12-23T10:00:00Z',
      version: 1,
      deletedAt: null,
    }),
    softDelete: vi.fn().mockResolvedValue(undefined),
    createSignedUploadUrl: createSignedUploadUrlMock,
    createSignedDownloadUrl: createSignedDownloadUrlMock,
  };

  return {
    useCases: new AttachmentsUseCases(repo),
    createMetadataMock,
    createSignedUploadUrlMock,
    createSignedDownloadUrlMock,
  };
}

describe('AttachmentsUseCases — Pièces justificatives & Supabase Storage', () => {
  it('nettoie le nom de fichier (anti path-traversal) et génère une URL signée d’upload', async () => {
    const { useCases, createMetadataMock } = createHarness();

    const res = await useCases.requestUploadUrl(CTX, {
      id: ATT_ID,
      organizationId: ORG_ID,
      entityType: 'transaction',
      entityId: TX_ID,
      fileName: '../../mon reçu #1.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 250_000,
    });

    expect(res.uploadUrl).toContain('signed');
    expect(createMetadataMock).toHaveBeenCalledWith(
      CTX,
      expect.objectContaining({
        fileName: 'mon_re_u_1.pdf',
        storagePath: `${ORG_ID}/transaction/${TX_ID}/${ATT_ID}_mon_re_u_1.pdf`,
      }),
    );
  });

  it('rejette un type MIME non autorisé ou un fichier > 10 Mo', async () => {
    const { useCases } = createHarness();

    await expect(
      useCases.requestUploadUrl(CTX, {
        id: ATT_ID,
        organizationId: ORG_ID,
        entityType: 'transaction',
        entityId: TX_ID,
        fileName: 'virus.exe',
        mimeType: 'application/x-msdownload',
        sizeBytes: 1000,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    await expect(
      useCases.requestUploadUrl(CTX, {
        id: ATT_ID,
        organizationId: ORG_ID,
        entityType: 'transaction',
        entityId: TX_ID,
        fileName: 'gros.pdf',
        mimeType: 'application/pdf',
        sizeBytes: MAX_ATTACHMENT_SIZE_BYTES + 1,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('génère une URL signée temporaire de téléchargement après contrôle RLS', async () => {
    const { useCases, createSignedDownloadUrlMock } = createHarness();

    const res = await useCases.getDownloadUrl(CTX, ORG_ID, ATT_ID);
    expect(res.downloadUrl).toContain('download/signed');
    expect(res.expiresInSeconds).toBe(300);
    expect(createSignedDownloadUrlMock).toHaveBeenCalledOnce();
  });
});
