-- =============================================================================
-- Migration 0016 : Plafonds de dépenses (organization_spending_limits)
-- Séparés de `planned_expenses` afin qu'un plafond journalier/hebdomadaire/mensuel
-- ne passe JAMAIS en "retard" (overdue) et ne réduise pas la trésorerie disponible.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.organization_spending_limits (
  organization_id UUID PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  daily_limit_xof BIGINT CHECK (daily_limit_xof IS NULL OR daily_limit_xof >= 0),
  weekly_limit_xof BIGINT CHECK (weekly_limit_xof IS NULL OR weekly_limit_xof >= 0),
  monthly_limit_xof BIGINT CHECK (monthly_limit_xof IS NULL OR monthly_limit_xof >= 0),
  auto_compute_from_daily BOOLEAN NOT NULL DEFAULT true,
  updated_by UUID REFERENCES auth.users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_organization_spending_limits_updated_at
  BEFORE UPDATE ON public.organization_spending_limits
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.organization_spending_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_spending_limits FORCE ROW LEVEL SECURITY;

-- Lecture : tous les membres de l'organisation ; aucune politique admin
CREATE POLICY "org_spending_limits_select_member" ON public.organization_spending_limits
  FOR SELECT USING (public.is_org_member(organization_id));

-- Écriture : owner et accountant uniquement
CREATE POLICY "org_spending_limits_insert_owner_accountant" ON public.organization_spending_limits
  FOR INSERT WITH CHECK (
    public.has_org_role(organization_id, ARRAY['owner', 'accountant']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  );

CREATE POLICY "org_spending_limits_update_owner_accountant" ON public.organization_spending_limits
  FOR UPDATE
  USING (
    public.has_org_role(organization_id, ARRAY['owner', 'accountant']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  )
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['owner', 'accountant']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  );

GRANT ALL PRIVILEGES ON TABLE public.organization_spending_limits TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.organization_spending_limits TO authenticated;

NOTIFY pgrst, 'reload schema';
