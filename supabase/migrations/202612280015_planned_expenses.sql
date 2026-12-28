-- =============================================================================
-- Migration 0015 : Dépenses prévisionnelles (planned_expenses)
-- Séparées de `transactions` pour ne jamais fausser la trésorerie réelle SMT
-- tant que l'utilisateur n'a pas confirmé le paiement.
-- Récurrences supportées : none, daily, weekly, monthly, quarterly, yearly.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.planned_expenses (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  fiscal_year_id UUID NOT NULL REFERENCES public.fiscal_years(id) ON DELETE RESTRICT,
  due_date DATE NOT NULL,
  label TEXT NOT NULL,
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  payment_support_id UUID NOT NULL REFERENCES public.payment_supports(id) ON DELETE RESTRICT,
  supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
  planned_amount_xof BIGINT NOT NULL CHECK (planned_amount_xof > 0),
  actual_amount_xof BIGINT CHECK (actual_amount_xof IS NULL OR actual_amount_xof > 0),
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'confirmed', 'cancelled')),
  recurrence TEXT NOT NULL DEFAULT 'none' CHECK (
    recurrence IN ('none', 'daily', 'weekly', 'monthly', 'quarterly', 'yearly')
  ),
  recurrence_end_date DATE,
  parent_planned_expense_id UUID REFERENCES public.planned_expenses(id) ON DELETE SET NULL,
  transaction_id UUID REFERENCES public.transactions(id) ON DELETE SET NULL,
  confirmed_at TIMESTAMPTZ,
  confirmed_by UUID REFERENCES auth.users(id),
  notes TEXT,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_planned_expenses_org_status_due
  ON public.planned_expenses (organization_id, status, due_date)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_planned_expenses_org_fy
  ON public.planned_expenses (organization_id, fiscal_year_id)
  WHERE deleted_at IS NULL;

CREATE TRIGGER trg_planned_expenses_version
  BEFORE UPDATE ON public.planned_expenses
  FOR EACH ROW EXECUTE FUNCTION public.bump_version_and_updated_at();

ALTER TABLE public.planned_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.planned_expenses FORCE ROW LEVEL SECURITY;

-- Politiques RLS membres uniquement — STRICTEMENT AUCUNE RÈGLE POUR L'ADMIN
CREATE POLICY "planned_expenses_select_member" ON public.planned_expenses
  FOR SELECT USING (public.is_org_member(organization_id));

CREATE POLICY "planned_expenses_insert_member" ON public.planned_expenses
  FOR INSERT WITH CHECK (
    public.has_org_role(organization_id, ARRAY['owner', 'employee', 'accountant']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  );

CREATE POLICY "planned_expenses_update_member" ON public.planned_expenses
  FOR UPDATE
  USING (
    public.has_org_role(organization_id, ARRAY['owner', 'employee', 'accountant']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  )
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['owner', 'employee', 'accountant']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  );

GRANT ALL PRIVILEGES ON TABLE public.planned_expenses TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.planned_expenses TO authenticated;

NOTIFY pgrst, 'reload schema';
