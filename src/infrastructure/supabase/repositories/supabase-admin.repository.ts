import { Injectable } from '@nestjs/common';
import type {
  AdminAccountTemplateInput,
  AdminActiveSessionItem,
  AdminAdjustSubscriptionInput,
  AdminAuditLogRow,
  AdminBusinessTypeInput,
  AdminOrganizationSummary,
  AdminPlanInput,
  AdminRepositoryPort,
  AdminSystemHealth,
  AdminTeamMember,
} from '../../../application/ports/admin.repository.js';
import type { UserRequestContext } from '../../../application/ports/organization.repository.js';
import { DomainError } from '../../../domain/common/domain-error.js';
import type {
  OrganizationStatus,
  SubscriptionStatus,
} from '../../../domain/value-objects/enums.js';
import {
  SupabaseServiceClient,
  SupabaseUserClientFactory,
} from '../supabase-clients.js';

interface AdminOrgRpcRow {
  id: string;
  name: string;
  business_type_code: string;
  business_type_name: string;
  status: OrganizationStatus;
  created_at: string;
  subscription_status: SubscriptionStatus | null;
  transactions_count: number;
}

interface AuditRow {
  id: string;
  actor_id: string | null;
  actor_role: string;
  organization_id: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

interface TeamRow {
  user_id: string;
  role: 'super_admin' | 'admin' | 'support';
  is_active: boolean;
  created_at: string;
}

interface ActiveSessionRpcRow {
  session_id: string;
  user_id: string;
  email: string | null;
  full_name: string;
  is_online: boolean;
  connected_at: string;
  last_activity_at: string;
  session_duration_seconds: number;
  last_sign_in_at: string | null;
  aal: string | null;
  ip_address: string | null;
  user_agent: string | null;
}

@Injectable()
export class SupabaseAdminRepository implements AdminRepositoryPort {
  constructor(
    private readonly userClientFactory: SupabaseUserClientFactory,
    private readonly serviceClient: SupabaseServiceClient,
  ) {}

  async getSystemHealth(ctx: UserRequestContext): Promise<AdminSystemHealth> {
    const mem = process.memoryUsage();
    const toMb = (bytes: number) => Math.round((bytes / 1024 / 1024) * 10) / 10;

    const client = this.userClientFactory.createForUser(ctx.accessToken);
    const start = performance.now();
    const { data, error } = await client.rpc('admin_get_system_health');
    const latencyMs = Math.round(performance.now() - start);

    if (error || !data) {
      return {
        apiStatus: 'degraded',
        timestamp: new Date().toISOString(),
        uptimeSeconds: Math.round(process.uptime()),
        nodeVersion: process.version,
        memoryMb: {
          rss: toMb(mem.rss),
          heapUsed: toMb(mem.heapUsed),
          heapTotal: toMb(mem.heapTotal),
        },
        database: {
          status: 'down',
          latencyMs,
          error: error?.message ?? 'RPC admin_get_system_health indisponible',
        },
      };
    }

    const stats = data as Record<string, unknown>;
    return {
      apiStatus: 'ok',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
      nodeVersion: process.version,
      memoryMb: {
        rss: toMb(mem.rss),
        heapUsed: toMb(mem.heapUsed),
        heapTotal: toMb(mem.heapTotal),
      },
      database: {
        status: 'up',
        latencyMs,
        sizePretty:
          typeof stats['db_size_pretty'] === 'string'
            ? stats['db_size_pretty']
            : undefined,
        sizeBytes: Number(stats['db_size_bytes'] ?? 0),
        activeConnections: Number(stats['active_db_connections'] ?? 0),
        totalUsers: Number(stats['total_users'] ?? 0),
        activeSessionsTotal: Number(stats['active_sessions_total'] ?? 0),
        onlineUsersLast15m: Number(stats['online_users_last_15m'] ?? 0),
        activeUsersLast24h: Number(stats['active_users_last_24h'] ?? 0),
        emailOutboxPending: Number(stats['email_outbox_pending'] ?? 0),
        emailOutboxFailed: Number(stats['email_outbox_failed'] ?? 0),
      },
    };
  }

  async listActiveSessions(
    ctx: UserRequestContext,
    onlineWindowMinutes: number,
    limit: number,
  ): Promise<AdminActiveSessionItem[]> {
    const client = this.userClientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client.rpc('admin_list_active_sessions', {
      p_online_window_minutes: onlineWindowMinutes,
      p_limit: limit,
    });

    if (error) {
      throw new DomainError(
        error.code === '42501' ? 'FORBIDDEN' : 'EXTERNAL_SERVICE_ERROR',
        error.message,
      );
    }

    const rows = Array.isArray(data) ? (data as ActiveSessionRpcRow[]) : [];
    return rows.map((r) => ({
      sessionId: r.session_id,
      userId: r.user_id,
      email: r.email,
      fullName: r.full_name,
      isOnline: r.is_online,
      connectedAt: r.connected_at,
      lastActivityAt: r.last_activity_at,
      sessionDurationSeconds: Number(r.session_duration_seconds),
      lastSignInAt: r.last_sign_in_at,
      aal: r.aal,
      ipAddress: r.ip_address,
      userAgent: r.user_agent,
    }));
  }

  async getDashboardStats(
    ctx: UserRequestContext,
  ): Promise<Record<string, unknown>> {
    // Exécuté avec le JWT admin -> la fonction SQL vérifie is_platform_admin()
    const client = this.userClientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client.rpc('admin_get_dashboard_stats');
    if (error || !data) {
      throw new DomainError(
        'FORBIDDEN',
        error?.message ?? 'Impossible de lire les statistiques admin.',
      );
    }
    return data as Record<string, unknown>;
  }

  async listOrganizations(
    ctx: UserRequestContext,
    params: {
      limit: number;
      offset: number;
      status?: OrganizationStatus;
      search?: string;
    },
  ): Promise<AdminOrganizationSummary[]> {
    const client = this.userClientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client.rpc('admin_list_organizations', {
      p_limit: params.limit,
      p_offset: params.offset,
      p_status: params.status ?? null,
      p_search: params.search ?? null,
    });

    if (error) {
      throw new DomainError('FORBIDDEN', error.message);
    }

    const rows = Array.isArray(data) ? (data as AdminOrgRpcRow[]) : [];
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      businessTypeCode: r.business_type_code,
      businessTypeName: r.business_type_name,
      status: r.status,
      createdAt: r.created_at,
      subscriptionStatus: r.subscription_status,
      transactionsCount: Number(r.transactions_count),
    }));
  }

  async setOrganizationStatus(
    organizationId: string,
    status: 'active' | 'suspended',
    reason: string | null,
  ): Promise<{ id: string; status: OrganizationStatus; name: string }> {
    const client = this.serviceClient.getClient();
    const { data, error } = await client
      .from('organizations')
      .update({
        status,
        suspended_reason: status === 'suspended' ? reason : null,
        suspended_at:
          status === 'suspended' ? new Date().toISOString() : null,
      })
      .eq('id', organizationId)
      .select('id, status, name')
      .single<{ id: string; status: OrganizationStatus; name: string }>();

    if (error || !data) {
      throw new DomainError(
        'NOT_FOUND',
        error?.message ?? 'Entreprise introuvable.',
      );
    }
    return data;
  }

  async findOwnerEmailForOrg(organizationId: string): Promise<string | null> {
    const client = this.serviceClient.getClient();
    const { data: membership } = await client
      .from('memberships')
      .select('user_id')
      .eq('organization_id', organizationId)
      .eq('role', 'owner')
      .is('deleted_at', null)
      .limit(1)
      .maybeSingle<{ user_id: string }>();
    if (!membership) return null;

    const { data: profile } = await client
      .from('profiles')
      .select('email')
      .eq('id', membership.user_id)
      .maybeSingle<{ email: string | null }>();
    return profile?.email ?? null;
  }

  async adjustSubscription(
    ctx: UserRequestContext,
    subscriptionId: string,
    input: AdminAdjustSubscriptionInput,
  ): Promise<Record<string, unknown>> {
    const client = this.userClientFactory.createForUser(ctx.accessToken);
    const patch: Record<string, unknown> = {};
    if (input.status !== undefined) patch['status'] = input.status;
    if (input.currentPeriodEnd !== undefined) {
      patch['current_period_end'] = input.currentPeriodEnd;
    }

    const { data: sub, error } = await client
      .from('subscriptions')
      .update(patch)
      .eq('id', subscriptionId)
      .select('*')
      .single<Record<string, unknown>>();

    if (error || !sub) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        error?.message ?? 'Abonnement introuvable.',
      );
    }

    if (input.recordManualPaymentXof !== undefined) {
      await client.from('payments').insert({
        organization_id: sub['organization_id'],
        subscription_id: subscriptionId,
        provider: 'manual_admin',
        provider_transaction_id: `MANUAL-${Date.now()}-${subscriptionId.slice(0, 8)}`,
        amount_xof: input.recordManualPaymentXof,
        status: 'succeeded',
        payment_method: 'manual',
        paid_at: new Date().toISOString(),
        verified_at: new Date().toISOString(),
        raw_webhook_payload: {
          recordedByAdmin: ctx.userId,
          reason: input.reason,
        },
      });
    }

    return sub;
  }

  async listPlans(
    ctx: UserRequestContext,
  ): Promise<Record<string, unknown>[]> {
    const client = this.userClientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('plans')
      .select('*')
      .order('price_xof', { ascending: true })
      .returns<Record<string, unknown>[]>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return data ?? [];
  }

  async createPlan(
    ctx: UserRequestContext,
    input: AdminPlanInput,
  ): Promise<Record<string, unknown>> {
    const client = this.userClientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('plans')
      .insert({
        code: input.code,
        name: input.name,
        description: input.description ?? null,
        price_xof: input.priceXof,
        billing_period_days: input.billingPeriodDays,
        trial_days: input.trialDays,
        grace_period_days: input.gracePeriodDays,
      })
      .select('*')
      .single<Record<string, unknown>>();
    if (error || !data) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        error?.message ?? 'Impossible de créer le plan.',
      );
    }
    return data;
  }

  async listBusinessTypes(
    ctx: UserRequestContext,
  ): Promise<Record<string, unknown>[]> {
    const client = this.userClientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('business_types')
      .select('*')
      .order('name', { ascending: true })
      .returns<Record<string, unknown>[]>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return data ?? [];
  }

  async createBusinessType(
    ctx: UserRequestContext,
    input: AdminBusinessTypeInput,
  ): Promise<Record<string, unknown>> {
    const client = this.userClientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('business_types')
      .insert({
        code: input.code,
        name: input.name,
        description: input.description ?? null,
      })
      .select('*')
      .single<Record<string, unknown>>();
    if (error || !data) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        error?.message ?? 'Impossible de créer le type de commerce.',
      );
    }
    return data;
  }

  async listAccountTemplates(
    ctx: UserRequestContext,
    businessTypeId?: string,
    templateVersion?: number,
  ): Promise<Record<string, unknown>[]> {
    const client = this.userClientFactory.createForUser(ctx.accessToken);
    let query = client
      .from('account_templates')
      .select('*')
      .order('template_version', { ascending: false })
      .order('smt_code', { ascending: true });
    if (businessTypeId) query = query.eq('business_type_id', businessTypeId);
    if (templateVersion) query = query.eq('template_version', templateVersion);

    const { data, error } = await query.returns<Record<string, unknown>[]>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return data ?? [];
  }

  async createAccountTemplate(
    ctx: UserRequestContext,
    input: AdminAccountTemplateInput,
  ): Promise<Record<string, unknown>> {
    const client = this.userClientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('account_templates')
      .insert({
        business_type_id: input.businessTypeId,
        template_version: input.templateVersion,
        smt_code: input.smtCode,
        label: input.label,
        nature: input.nature,
      })
      .select('*')
      .single<Record<string, unknown>>();
    if (error || !data) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        error?.message ?? 'Impossible de créer le modèle de compte.',
      );
    }
    return data;
  }

  async listAuditLogs(
    ctx: UserRequestContext,
    limit: number,
    action?: string,
  ): Promise<AdminAuditLogRow[]> {
    const client = this.userClientFactory.createForUser(ctx.accessToken);
    let query = client
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (action) query = query.eq('action', action);

    const { data, error } = await query.returns<AuditRow[]>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);

    return (data ?? []).map((r) => ({
      id: r.id,
      actorId: r.actor_id,
      actorRole: r.actor_role,
      organizationId: r.organization_id,
      action: r.action,
      resourceType: r.resource_type,
      resourceId: r.resource_id,
      metadata: r.metadata ?? {},
      createdAt: r.created_at,
    }));
  }

  async listAdminTeam(ctx: UserRequestContext): Promise<AdminTeamMember[]> {
    const client = this.userClientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('platform_admins')
      .select('user_id, role, is_active, created_at')
      .order('created_at', { ascending: false })
      .returns<TeamRow[]>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return (data ?? []).map((r) => ({
      userId: r.user_id,
      role: r.role,
      isActive: r.is_active,
      createdAt: r.created_at,
    }));
  }

  async addAdminTeamMember(
    ctx: UserRequestContext,
    userId: string,
    role: 'super_admin' | 'admin' | 'support',
  ): Promise<AdminTeamMember> {
    const client = this.userClientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('platform_admins')
      .insert({
        user_id: userId,
        role,
        is_active: true,
        created_by: ctx.userId,
      })
      .select('user_id, role, is_active, created_at')
      .single<TeamRow>();
    if (error || !data) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        error?.message ?? 'Impossible d’ajouter cet administrateur.',
      );
    }
    return {
      userId: data.user_id,
      role: data.role,
      isActive: data.is_active,
      createdAt: data.created_at,
    };
  }

  async listEmailOutbox(
    ctx: UserRequestContext,
    limit: number,
  ): Promise<Record<string, unknown>[]> {
    const client = this.userClientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('email_outbox')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit)
      .returns<Record<string, unknown>[]>();
    if (error) throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    return data ?? [];
  }
}
