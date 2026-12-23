import type { UserRequestContext } from './organization.repository.js';

export interface AuditLogEntryInput {
  actorId: string;
  actorRole: string;
  organizationId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
}

export interface AuditLogRepositoryPort {
  record(
    ctx: UserRequestContext | null,
    entry: AuditLogEntryInput,
  ): Promise<void>;
}

export const AUDIT_LOG_REPOSITORY_PORT = Symbol('AUDIT_LOG_REPOSITORY_PORT');

export type EmailTemplateKey =
  | 'bienvenue'
  | 'rappel_echeance'
  | 'paiement_recu'
  | 'abonnement_expire'
  | 'suspension'
  | 'reactivation'
  | 'facture'
  | 'invitation_membre';

export interface EnqueueEmailInput {
  organizationId?: string | null;
  toEmail: string;
  templateKey: EmailTemplateKey;
  payload: Record<string, unknown>;
}

export interface EmailOutboxRepositoryPort {
  enqueue(input: EnqueueEmailInput): Promise<void>;
}

export const EMAIL_OUTBOX_REPOSITORY_PORT = Symbol(
  'EMAIL_OUTBOX_REPOSITORY_PORT',
);
