import type {
  AccountNature,
  OrganizationStatus,
  SubscriptionStatus,
} from '../../domain/value-objects/enums.js';
import type { UserRequestContext } from './organization.repository.js';

export interface AdminOrganizationSummary {
  id: string;
  name: string;
  businessTypeCode: string;
  businessTypeName: string;
  status: OrganizationStatus;
  createdAt: string;
  subscriptionStatus: SubscriptionStatus | null;
  transactionsCount: number;
}

export interface AdminPlanInput {
  code: string;
  name: string;
  description?: string | null;
  priceXof: number;
  billingPeriodDays: number;
  trialDays: number;
  gracePeriodDays: number;
}

export interface AdminBusinessTypeInput {
  code: string;
  name: string;
  description?: string | null;
}

export interface AdminAccountTemplateInput {
  businessTypeId: string;
  templateVersion: number;
  smtCode: string;
  label: string;
  nature: AccountNature;
}

export interface AdminAdjustSubscriptionInput {
  status?: SubscriptionStatus;
  currentPeriodEnd?: string;
  recordManualPaymentXof?: number;
  reason: string;
}

export interface AdminAuditLogRow {
  id: string;
  actorId: string | null;
  actorRole: string;
  organizationId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface AdminTeamMember {
  userId: string;
  role: 'super_admin' | 'admin' | 'support';
  isActive: boolean;
  createdAt: string;
}

export interface AdminSystemHealth {
  apiStatus: 'ok' | 'degraded';
  timestamp: string;
  uptimeSeconds: number;
  nodeVersion: string;
  memoryMb: {
    rss: number;
    heapUsed: number;
    heapTotal: number;
  };
  database: {
    status: 'up' | 'down';
    latencyMs: number;
    sizePretty?: string;
    sizeBytes?: number;
    activeConnections?: number;
    totalUsers?: number;
    activeSessionsTotal?: number;
    onlineUsersLast15m?: number;
    activeUsersLast24h?: number;
    emailOutboxPending?: number;
    emailOutboxFailed?: number;
    error?: string;
  };
}

export interface AdminActiveSessionItem {
  sessionId: string;
  userId: string;
  email: string | null;
  fullName: string;
  isOnline: boolean;
  connectedAt: string;
  lastActivityAt: string;
  sessionDurationSeconds: number;
  lastSignInAt: string | null;
  aal: string | null;
  ipAddress: string | null;
  userAgent: string | null;
}

export interface AdminRepositoryPort {
  getSystemHealth(ctx: UserRequestContext): Promise<AdminSystemHealth>;
  listActiveSessions(
    ctx: UserRequestContext,
    onlineWindowMinutes: number,
    limit: number,
  ): Promise<AdminActiveSessionItem[]>;
  getDashboardStats(ctx: UserRequestContext): Promise<Record<string, unknown>>;

  listOrganizations(
    ctx: UserRequestContext,
    params: {
      limit: number;
      offset: number;
      status?: OrganizationStatus;
      search?: string;
    },
  ): Promise<AdminOrganizationSummary[]>;

  setOrganizationStatus(
    organizationId: string,
    status: 'active' | 'suspended',
    reason: string | null,
  ): Promise<{ id: string; status: OrganizationStatus; name: string }>;

  findOwnerEmailForOrg(organizationId: string): Promise<string | null>;

  adjustSubscription(
    ctx: UserRequestContext,
    subscriptionId: string,
    input: AdminAdjustSubscriptionInput,
  ): Promise<Record<string, unknown>>;

  listPlans(ctx: UserRequestContext): Promise<Record<string, unknown>[]>;
  createPlan(
    ctx: UserRequestContext,
    input: AdminPlanInput,
  ): Promise<Record<string, unknown>>;

  listBusinessTypes(
    ctx: UserRequestContext,
  ): Promise<Record<string, unknown>[]>;
  createBusinessType(
    ctx: UserRequestContext,
    input: AdminBusinessTypeInput,
  ): Promise<Record<string, unknown>>;

  listAccountTemplates(
    ctx: UserRequestContext,
    businessTypeId?: string,
    templateVersion?: number,
  ): Promise<Record<string, unknown>[]>;
  createAccountTemplate(
    ctx: UserRequestContext,
    input: AdminAccountTemplateInput,
  ): Promise<Record<string, unknown>>;

  listAuditLogs(
    ctx: UserRequestContext,
    limit: number,
    action?: string,
  ): Promise<AdminAuditLogRow[]>;

  listAdminTeam(ctx: UserRequestContext): Promise<AdminTeamMember[]>;
  addAdminTeamMember(
    ctx: UserRequestContext,
    userId: string,
    role: 'super_admin' | 'admin' | 'support',
  ): Promise<AdminTeamMember>;

  listEmailOutbox(
    ctx: UserRequestContext,
    limit: number,
  ): Promise<Record<string, unknown>[]>;
}

export const ADMIN_REPOSITORY_PORT = Symbol('ADMIN_REPOSITORY_PORT');
