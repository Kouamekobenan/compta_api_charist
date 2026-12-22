-- =============================================================================
-- Migration 0007 : Politiques RLS (Row Level Security) — Sécurité maximale
--
-- RÈGLES CRITIQUES :
-- 1. RLS activée ET forcée sur toutes les 29 tables.
-- 2. Un utilisateur ne lit/écrit que les lignes des entreprises dont il est membre,
--    selon son rôle (owner, employee, accountant).
-- 3. Si l'entreprise est suspendue/archivée ou l'abonnement expiré/suspendu :
--    LECTURE ET EXPORT UNIQUEMENT (toute écriture bloquée par is_org_writable()).
-- 4. L'administrateur de la plateforme n'a AUCUNE règle RLS sur :
--    transactions, transfers, inventories, orders, order_lines, invoices,
--    invoice_lines, customers, suppliers, products, stock_movements,
--    attachments, fne_exchange_logs, accounts, payment_supports,
--    fiscal_years, opening_balances.
-- =============================================================================

-- Helpers SECURITY DEFINER (search_path verrouillé)
CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.platform_admins pa
    WHERE pa.user_id = auth.uid()
      AND pa.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_org_member(p_org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.memberships m
    WHERE m.organization_id = p_org_id
      AND m.user_id = auth.uid()
      AND m.deleted_at IS NULL
  );
$$;

CREATE OR REPLACE FUNCTION public.has_org_role(p_org_id UUID, p_roles public.membership_role[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.memberships m
    WHERE m.organization_id = p_org_id
      AND m.user_id = auth.uid()
      AND m.role = ANY(p_roles)
      AND m.deleted_at IS NULL
  );
$$;

CREATE OR REPLACE FUNCTION public.is_org_writable(p_org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organizations o
    WHERE o.id = p_org_id
      AND o.status = 'active'
      AND o.deleted_at IS NULL
      AND (
        -- Autorisé si aucun abonnement encore initialisé (création initiale)
        -- OU si l'abonnement actif est en trial / active / past_due
        NOT EXISTS (
          SELECT 1 FROM public.subscriptions s
          WHERE s.organization_id = o.id AND s.deleted_at IS NULL
        )
        OR EXISTS (
          SELECT 1 FROM public.subscriptions s
          WHERE s.organization_id = o.id
            AND s.deleted_at IS NULL
            AND s.status IN ('trial', 'active', 'past_due')
        )
      )
  );
$$;

-- Activer et forcer la RLS sur toutes les tables
DO $$
DECLARE
  v_table TEXT;
  v_all_tables TEXT[] := ARRAY[
    'profiles', 'platform_admins', 'business_types', 'account_templates',
    'organizations', 'memberships', 'accounts', 'payment_supports',
    'fiscal_years', 'opening_balances', 'transactions', 'transfers',
    'inventories', 'products', 'stock_movements', 'customers',
    'suppliers', 'orders', 'order_lines', 'invoices', 'invoice_lines',
    'attachments', 'fne_exchange_logs', 'plans', 'subscriptions',
    'payments', 'audit_logs', 'email_outbox', 'sync_operations'
  ];
BEGIN
  FOREACH v_table IN ARRAY v_all_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', v_table);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY;', v_table);
  END LOOP;
END;
$$;

-- =============================================================================
-- 1. profiles
-- =============================================================================
CREATE POLICY "profiles_select_self" ON public.profiles
  FOR SELECT USING (id = auth.uid());

CREATE POLICY "profiles_update_self" ON public.profiles
  FOR UPDATE USING (id = auth.uid()) WITH CHECK (id = auth.uid());

-- =============================================================================
-- 2. platform_admins (lecture de son propre statut uniquement ; gestion par admin actif)
-- =============================================================================
CREATE POLICY "platform_admins_select_self_or_admin" ON public.platform_admins
  FOR SELECT USING (user_id = auth.uid() OR public.is_platform_admin());

CREATE POLICY "platform_admins_manage_admin" ON public.platform_admins
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

-- =============================================================================
-- 3. Référentiels globaux : business_types, account_templates, plans
-- =============================================================================
CREATE POLICY "business_types_select_auth" ON public.business_types
  FOR SELECT USING (auth.uid() IS NOT NULL);

CREATE POLICY "business_types_manage_admin" ON public.business_types
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

CREATE POLICY "account_templates_select_auth" ON public.account_templates
  FOR SELECT USING (auth.uid() IS NOT NULL);

CREATE POLICY "account_templates_manage_admin" ON public.account_templates
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

CREATE POLICY "plans_select_auth" ON public.plans
  FOR SELECT USING (auth.uid() IS NOT NULL);

CREATE POLICY "plans_manage_admin" ON public.plans
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

-- =============================================================================
-- 4. organizations & memberships
-- =============================================================================
CREATE POLICY "organizations_select_member" ON public.organizations
  FOR SELECT USING (public.is_org_member(id));

CREATE POLICY "organizations_insert_authenticated" ON public.organizations
  FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY "organizations_update_owner" ON public.organizations
  FOR UPDATE
  USING (public.has_org_role(id, ARRAY['owner']::public.membership_role[]))
  WITH CHECK (public.has_org_role(id, ARRAY['owner']::public.membership_role[]));

CREATE POLICY "memberships_select_member" ON public.memberships
  FOR SELECT USING (public.is_org_member(organization_id) OR user_id = auth.uid());

CREATE POLICY "memberships_insert_owner_or_creator" ON public.memberships
  FOR INSERT WITH CHECK (
    (user_id = auth.uid() AND role = 'owner')
    OR (
      public.has_org_role(organization_id, ARRAY['owner']::public.membership_role[])
      AND public.is_org_writable(organization_id)
    )
  );

CREATE POLICY "memberships_update_owner" ON public.memberships
  FOR UPDATE
  USING (
    public.has_org_role(organization_id, ARRAY['owner']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  )
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['owner']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  );

-- =============================================================================
-- 5. Tables comptables & métier sensibles — STRICTEMENT AUCUNE RÈGLE POUR L'ADMIN
-- =============================================================================

-- accounts
CREATE POLICY "accounts_select_member" ON public.accounts
  FOR SELECT USING (public.is_org_member(organization_id));
CREATE POLICY "accounts_write_owner_accountant" ON public.accounts
  FOR INSERT WITH CHECK (
    public.has_org_role(organization_id, ARRAY['owner', 'accountant']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  );
CREATE POLICY "accounts_update_owner_accountant" ON public.accounts
  FOR UPDATE
  USING (
    public.has_org_role(organization_id, ARRAY['owner', 'accountant']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  )
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['owner', 'accountant']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  );

-- payment_supports
CREATE POLICY "payment_supports_select_member" ON public.payment_supports
  FOR SELECT USING (public.is_org_member(organization_id));
CREATE POLICY "payment_supports_write_owner" ON public.payment_supports
  FOR INSERT WITH CHECK (
    public.has_org_role(organization_id, ARRAY['owner']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  );
CREATE POLICY "payment_supports_update_owner" ON public.payment_supports
  FOR UPDATE
  USING (
    public.has_org_role(organization_id, ARRAY['owner']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  )
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['owner']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  );

-- fiscal_years
CREATE POLICY "fiscal_years_select_member" ON public.fiscal_years
  FOR SELECT USING (public.is_org_member(organization_id));
CREATE POLICY "fiscal_years_write_owner_accountant" ON public.fiscal_years
  FOR INSERT WITH CHECK (
    public.has_org_role(organization_id, ARRAY['owner', 'accountant']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  );
CREATE POLICY "fiscal_years_update_owner_accountant" ON public.fiscal_years
  FOR UPDATE
  USING (
    public.has_org_role(organization_id, ARRAY['owner', 'accountant']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  )
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['owner', 'accountant']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  );

-- opening_balances
CREATE POLICY "opening_balances_select_member" ON public.opening_balances
  FOR SELECT USING (public.is_org_member(organization_id));
CREATE POLICY "opening_balances_write_owner_accountant" ON public.opening_balances
  FOR INSERT WITH CHECK (
    public.has_org_role(organization_id, ARRAY['owner', 'accountant']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  );
CREATE POLICY "opening_balances_update_owner_accountant" ON public.opening_balances
  FOR UPDATE
  USING (
    public.has_org_role(organization_id, ARRAY['owner', 'accountant']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  )
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['owner', 'accountant']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  );

-- transactions (aucun DELETE, aucune politique admin)
CREATE POLICY "transactions_select_member" ON public.transactions
  FOR SELECT USING (public.is_org_member(organization_id));
CREATE POLICY "transactions_insert_member" ON public.transactions
  FOR INSERT WITH CHECK (
    public.has_org_role(organization_id, ARRAY['owner', 'employee', 'accountant']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  );
CREATE POLICY "transactions_update_reversal_only" ON public.transactions
  FOR UPDATE
  USING (
    public.has_org_role(organization_id, ARRAY['owner', 'accountant']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  )
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['owner', 'accountant']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  );

-- transfers (aucune politique admin)
CREATE POLICY "transfers_select_member" ON public.transfers
  FOR SELECT USING (public.is_org_member(organization_id));
CREATE POLICY "transfers_insert_member" ON public.transfers
  FOR INSERT WITH CHECK (
    public.has_org_role(organization_id, ARRAY['owner', 'employee', 'accountant']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  );

-- inventories (aucune politique admin)
CREATE POLICY "inventories_select_member" ON public.inventories
  FOR SELECT USING (public.is_org_member(organization_id));
CREATE POLICY "inventories_insert_owner_accountant" ON public.inventories
  FOR INSERT WITH CHECK (
    public.has_org_role(organization_id, ARRAY['owner', 'accountant']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  );
CREATE POLICY "inventories_update_owner_accountant" ON public.inventories
  FOR UPDATE
  USING (
    public.has_org_role(organization_id, ARRAY['owner', 'accountant']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  )
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['owner', 'accountant']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  );

-- Tables commerciales & pièces jointes (STRICTEMENT AUCUNE POLITIQUE ADMIN)
DO $$
DECLARE
  v_table TEXT;
  v_commercial_tables TEXT[] := ARRAY[
    'products', 'stock_movements', 'customers', 'suppliers',
    'orders', 'order_lines', 'invoices', 'invoice_lines',
    'attachments', 'fne_exchange_logs'
  ];
BEGIN
  FOREACH v_table IN ARRAY v_commercial_tables LOOP
    EXECUTE format(
      'CREATE POLICY "%s_select_member" ON public.%I FOR SELECT USING (public.is_org_member(organization_id));',
      v_table, v_table
    );
    EXECUTE format(
      'CREATE POLICY "%s_insert_member" ON public.%I FOR INSERT WITH CHECK (public.has_org_role(organization_id, ARRAY[''owner'', ''employee'', ''accountant'']::public.membership_role[]) AND public.is_org_writable(organization_id));',
      v_table, v_table
    );
    EXECUTE format(
      'CREATE POLICY "%s_update_member" ON public.%I FOR UPDATE USING (public.has_org_role(organization_id, ARRAY[''owner'', ''employee'', ''accountant'']::public.membership_role[]) AND public.is_org_writable(organization_id)) WITH CHECK (public.has_org_role(organization_id, ARRAY[''owner'', ''employee'', ''accountant'']::public.membership_role[]) AND public.is_org_writable(organization_id));',
      v_table, v_table
    );
  END LOOP;
END;
$$;

-- =============================================================================
-- 6. Abonnements, paiements, audit, outbox, sync
-- =============================================================================
CREATE POLICY "subscriptions_select_member_or_admin" ON public.subscriptions
  FOR SELECT USING (
    public.has_org_role(organization_id, ARRAY['owner', 'accountant']::public.membership_role[])
    OR public.is_platform_admin()
  );

CREATE POLICY "subscriptions_manage_admin" ON public.subscriptions
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

CREATE POLICY "payments_select_member_or_admin" ON public.payments
  FOR SELECT USING (
    public.has_org_role(organization_id, ARRAY['owner', 'accountant']::public.membership_role[])
    OR public.is_platform_admin()
  );

CREATE POLICY "payments_manage_admin" ON public.payments
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

CREATE POLICY "audit_logs_select_owner_or_admin" ON public.audit_logs
  FOR SELECT USING (
    public.is_platform_admin()
    OR (
      organization_id IS NOT NULL
      AND public.has_org_role(organization_id, ARRAY['owner']::public.membership_role[])
    )
  );

CREATE POLICY "audit_logs_insert_authenticated" ON public.audit_logs
  FOR INSERT WITH CHECK (auth.uid() IS NOT NULL AND actor_id = auth.uid());

CREATE POLICY "email_outbox_select_admin" ON public.email_outbox
  FOR SELECT USING (public.is_platform_admin());

CREATE POLICY "sync_operations_select_member" ON public.sync_operations
  FOR SELECT USING (public.is_org_member(organization_id));

CREATE POLICY "sync_operations_insert_member" ON public.sync_operations
  FOR INSERT WITH CHECK (
    public.is_org_member(organization_id)
    AND public.is_org_writable(organization_id)
    AND user_id = auth.uid()
  );
