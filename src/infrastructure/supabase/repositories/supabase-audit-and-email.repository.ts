import { Injectable, Logger } from '@nestjs/common';
import type {
  AuditLogEntryInput,
  AuditLogRepositoryPort,
  EmailOutboxRepositoryPort,
  EnqueueEmailInput,
} from '../../../application/ports/audit-and-email.ports.js';
import type { UserRequestContext } from '../../../application/ports/organization.repository.js';
import {
  SupabaseServiceClient,
  SupabaseUserClientFactory,
} from '../supabase-clients.js';

@Injectable()
export class SupabaseAuditLogRepository implements AuditLogRepositoryPort {
  private readonly logger = new Logger(SupabaseAuditLogRepository.name);

  constructor(
    private readonly userClientFactory: SupabaseUserClientFactory,
    private readonly serviceClient: SupabaseServiceClient,
  ) {}

  async record(
    ctx: UserRequestContext | null,
    entry: AuditLogEntryInput,
  ): Promise<void> {
    try {
      const client = ctx
        ? this.userClientFactory.createForUser(ctx.accessToken)
        : this.serviceClient.getClient();

      const { error } = await client.from('audit_logs').insert({
        actor_id: entry.actorId,
        actor_role: entry.actorRole,
        organization_id: entry.organizationId ?? null,
        action: entry.action,
        resource_type: entry.resourceType,
        resource_id: entry.resourceId ?? null,
        metadata: entry.metadata ?? {},
        ip_address: entry.ipAddress ?? null,
        user_agent: entry.userAgent ?? null,
      });

      if (error) {
        this.logger.warn(`Échec écriture audit_logs: ${error.message}`);
      }
    } catch (err) {
      this.logger.warn(
        `Journal d'audit indisponible: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}

@Injectable()
export class SupabaseEmailOutboxRepository
  implements EmailOutboxRepositoryPort
{
  private readonly logger = new Logger(SupabaseEmailOutboxRepository.name);

  constructor(private readonly serviceClient: SupabaseServiceClient) {}

  async enqueue(input: EnqueueEmailInput): Promise<void> {
    try {
      const client = this.serviceClient.getClient();
      const { error } = await client.from('email_outbox').insert({
        organization_id: input.organizationId ?? null,
        to_email: input.toEmail,
        template_key: input.templateKey,
        payload: input.payload,
      });
      if (error) {
        this.logger.warn(`Échec mise en file email_outbox: ${error.message}`);
      }
    } catch (err) {
      this.logger.warn(
        `File email_outbox indisponible: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
