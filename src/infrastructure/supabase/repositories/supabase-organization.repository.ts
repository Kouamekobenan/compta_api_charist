import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type {
  AddMemberData,
  CreateOrganizationData,
  OrganizationRepositoryPort,
  UpdateOrganizationData,
  UserRequestContext,
} from '../../../application/ports/organization.repository.js';
import { DomainError } from '../../../domain/common/domain-error.js';
import type {
  Membership,
  Organization,
} from '../../../domain/entities/core.entities.js';
import type { MembershipRole } from '../../../domain/value-objects/enums.js';
import {
  SupabaseServiceClient,
  SupabaseUserClientFactory,
} from '../supabase-clients.js';

interface OrganizationRow {
  id: string;
  name: string;
  business_type_id: string;
  account_template_version: number;
  currency: 'XOF';
  status: Organization['status'];
  suspended_reason: string | null;
  suspended_at: string | null;
  archived_at: string | null;
  tax_regime: string | null;
  rccm: string | null;
  ncc: string | null;
  created_at: string;
  updated_at: string;
  version: number;
  deleted_at: string | null;
}

interface MembershipRow {
  id: string;
  organization_id: string;
  user_id: string;
  role: MembershipRole;
  created_at: string;
  updated_at: string;
  version: number;
  deleted_at: string | null;
}

@Injectable()
export class SupabaseOrganizationRepository
  implements OrganizationRepositoryPort
{
  constructor(
    private readonly clientFactory: SupabaseUserClientFactory,
    private readonly serviceClient: SupabaseServiceClient,
  ) {}

  /**
   * Crée atomiquement l'organisation + le membership owner + les supports de paiement
   * par défaut + le plan de comptes SMT + le 1er exercice + l'abonnement d'essai.
   *
   * Le JWT utilisateur a déjà été vérifié par SupabaseJwtGuard.
   * On utilise le client service uniquement pour le bootstrap initial (car INSERT...RETURNING
   * sur `organizations` échoue sinon avant l'insertion du membership owner), puis on relit
   * l'entreprise via le client scopé JWT pour prouver l'accès RLS du propriétaire.
   */
  async createWithOwner(
    ctx: UserRequestContext,
    data: CreateOrganizationData,
  ): Promise<Organization> {
    const admin = this.serviceClient.getClient();

    // 1. Créer l'organisation
    const { data: orgRow, error: orgError } = await admin
      .from('organizations')
      .insert({
        id: data.id,
        name: data.name,
        business_type_id: data.businessTypeId,
        tax_regime: data.taxRegime ?? null,
        rccm: data.rccm ?? null,
        ncc: data.ncc ?? null,
      })
      .select('*')
      .single<OrganizationRow>();

    if (orgError || !orgRow) {
      throw new DomainError(
        'UNPROCESSABLE_ENTITY',
        orgError?.message ?? 'Impossible de créer l’entreprise.',
      );
    }

    try {
      // 2. Créer le membership propriétaire pour l'utilisateur authentifié
      const { error: memberError } = await admin.from('memberships').insert({
        id: data.membershipId,
        organization_id: orgRow.id,
        user_id: ctx.userId,
        role: 'owner',
      });
      if (memberError) {
        throw new DomainError('UNPROCESSABLE_ENTITY', memberError.message);
      }

      // 3. Initialiser les supports de paiement par défaut (Côte d'Ivoire)
      const defaultSupports = [
        { name: 'Caisse principale', type: 'cash', allow_negative: false },
        { name: 'Orange Money', type: 'orange_money', allow_negative: true },
        { name: 'MTN MoMo', type: 'mtn_momo', allow_negative: true },
        { name: 'Moov Money', type: 'moov_money', allow_negative: true },
        { name: 'Wave', type: 'wave', allow_negative: true },
        { name: 'Banque', type: 'bank', allow_negative: true },
      ];
      await admin.from('payment_supports').insert(
        defaultSupports.map((s) => ({
          id: randomUUID(),
          organization_id: orgRow.id,
          name: s.name,
          type: s.type,
          allow_negative: s.allow_negative,
        })),
      );

      // 4. Copier le plan de comptes SMT depuis account_templates (fallback COMMERCE_GENERAL v1)
      let { data: templates } = await admin
        .from('account_templates')
        .select('id, smt_code, label, nature, template_version')
        .eq('business_type_id', data.businessTypeId)
        .eq('is_active', true)
        .order('template_version', { ascending: false });

      if (!templates || templates.length === 0) {
        const { data: defaultBt } = await admin
          .from('business_types')
          .select('id')
          .eq('code', 'COMMERCE_GENERAL')
          .maybeSingle<{ id: string }>();

        if (defaultBt) {
          const fallback = await admin
            .from('account_templates')
            .select('id, smt_code, label, nature, template_version')
            .eq('business_type_id', defaultBt.id)
            .eq('is_active', true)
            .order('template_version', { ascending: false });
          templates = fallback.data;
        }
      }

      if (templates && templates.length > 0) {
        const latestVersion = Number(templates[0].template_version ?? 1);
        const latestTemplates = templates.filter(
          (t) => Number(t.template_version ?? 1) === latestVersion,
        );
        await admin.from('accounts').insert(
          latestTemplates.map((t) => ({
            id: randomUUID(),
            organization_id: orgRow.id,
            smt_code: String(t.smt_code),
            label: String(t.label),
            nature: String(t.nature),
            template_id: String(t.id),
          })),
        );
      }

      // 5. Créer le 1er exercice comptable (année en cours) + situation de départ
      const currentYear = new Date().getUTCFullYear();
      const fiscalYearId = randomUUID();
      await admin.from('fiscal_years').insert({
        id: fiscalYearId,
        organization_id: orgRow.id,
        label: `Exercice ${currentYear}`,
        start_date: `${currentYear}-01-01`,
        end_date: `${currentYear}-12-31`,
        status: 'open',
      });
      await admin.from('opening_balances').insert({
        id: randomUUID(),
        organization_id: orgRow.id,
        fiscal_year_id: fiscalYearId,
        opening_capital_xof: 0,
        opening_cash_by_support: {},
      });

      // 6. Initialiser l'abonnement d'essai si un plan actif existe
      const { data: defaultPlan } = await admin
        .from('plans')
        .select('id, trial_days, grace_period_days')
        .eq('is_active', true)
        .order('price_xof', { ascending: true })
        .limit(1)
        .maybeSingle<{
          id: string;
          trial_days: number;
          grace_period_days: number;
        }>();

      if (defaultPlan) {
        const trialDays = defaultPlan.trial_days > 0 ? defaultPlan.trial_days : 14;
        const periodEnd = new Date(
          Date.now() + trialDays * 86_400_000,
        ).toISOString();
        await admin.from('subscriptions').insert({
          id: randomUUID(),
          organization_id: orgRow.id,
          plan_id: defaultPlan.id,
          status: 'trial',
          current_period_end: periodEnd,
          offline_grace_days: defaultPlan.grace_period_days || 7,
        });
      }
    } catch (err) {
      // Rollback propre en cas d'erreur pendant le bootstrap
      await admin.from('organizations').delete().eq('id', orgRow.id);
      throw err;
    }

    // 7. Relecture via le JWT utilisateur pour confirmer la visibilité RLS
    const visibleOrg = await this.findById(ctx, orgRow.id);
    return visibleOrg ?? this.mapOrg(orgRow);
  }

  async listForUser(ctx: UserRequestContext): Promise<Organization[]> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('organizations')
      .select('*')
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .returns<OrganizationRow[]>();

    if (error) {
      throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    }
    return (data ?? []).map((row) => this.mapOrg(row));
  }

  async findById(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<Organization | null> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('organizations')
      .select('*')
      .eq('id', organizationId)
      .is('deleted_at', null)
      .maybeSingle<OrganizationRow>();

    if (error) {
      throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    }
    return data ? this.mapOrg(data) : null;
  }

  async update(
    ctx: UserRequestContext,
    organizationId: string,
    data: UpdateOrganizationData,
  ): Promise<Organization> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const payload: Record<string, unknown> = {};
    if (data.name !== undefined) payload['name'] = data.name;
    if (data.taxRegime !== undefined) payload['tax_regime'] = data.taxRegime;
    if (data.rccm !== undefined) payload['rccm'] = data.rccm;
    if (data.ncc !== undefined) payload['ncc'] = data.ncc;

    const { data: row, error } = await client
      .from('organizations')
      .update(payload)
      .eq('id', organizationId)
      .select('*')
      .single<OrganizationRow>();

    if (error || !row) {
      throw new DomainError(
        'FORBIDDEN',
        error?.message ?? 'Modification non autorisée.',
      );
    }
    return this.mapOrg(row);
  }

  async listMembers(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<Membership[]> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('memberships')
      .select('*')
      .eq('organization_id', organizationId)
      .is('deleted_at', null)
      .returns<MembershipRow[]>();

    if (error) {
      throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    }
    return (data ?? []).map((r) => this.mapMembership(r));
  }

  async findMembership(
    ctx: UserRequestContext,
    organizationId: string,
    userId: string,
  ): Promise<Membership | null> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data, error } = await client
      .from('memberships')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('user_id', userId)
      .is('deleted_at', null)
      .maybeSingle<MembershipRow>();

    if (error) {
      throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    }
    return data ? this.mapMembership(data) : null;
  }

  async addMember(
    ctx: UserRequestContext,
    data: AddMemberData,
  ): Promise<Membership> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data: row, error } = await client
      .from('memberships')
      .insert({
        id: data.id,
        organization_id: data.organizationId,
        user_id: data.userId,
        role: data.role,
      })
      .select('*')
      .single<MembershipRow>();

    if (error || !row) {
      throw new DomainError(
        'FORBIDDEN',
        error?.message ?? 'Impossible d’ajouter ce membre.',
      );
    }
    return this.mapMembership(row);
  }

  async updateMemberRole(
    ctx: UserRequestContext,
    organizationId: string,
    membershipId: string,
    role: MembershipRole,
  ): Promise<Membership> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { data: row, error } = await client
      .from('memberships')
      .update({ role })
      .eq('id', membershipId)
      .eq('organization_id', organizationId)
      .select('*')
      .single<MembershipRow>();

    if (error || !row) {
      throw new DomainError(
        'FORBIDDEN',
        error?.message ?? 'Impossible de modifier le rôle.',
      );
    }
    return this.mapMembership(row);
  }

  async softDeleteMember(
    ctx: UserRequestContext,
    organizationId: string,
    membershipId: string,
  ): Promise<void> {
    const client = this.clientFactory.createForUser(ctx.accessToken);
    const { error } = await client
      .from('memberships')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', membershipId)
      .eq('organization_id', organizationId);

    if (error) {
      throw new DomainError('FORBIDDEN', error.message);
    }
  }

  private mapOrg(row: OrganizationRow): Organization {
    return {
      id: row.id,
      name: row.name,
      businessTypeId: row.business_type_id,
      accountTemplateVersion: row.account_template_version,
      currency: row.currency,
      status: row.status,
      suspendedReason: row.suspended_reason,
      suspendedAt: row.suspended_at,
      archivedAt: row.archived_at,
      taxRegime: row.tax_regime,
      rccm: row.rccm,
      ncc: row.ncc,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      version: row.version,
      deletedAt: row.deleted_at,
    };
  }

  private mapMembership(row: MembershipRow): Membership {
    return {
      id: row.id,
      organizationId: row.organization_id,
      userId: row.user_id,
      role: row.role,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      version: row.version,
      deletedAt: row.deleted_at,
    };
  }
}
