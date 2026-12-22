-- =============================================================================
-- Migration 0010 : Synchronisation hors connexion transactionnelle &
--                  numérotation définitive des factures à la sync
--
-- IMPORTANT : process_sync_batch est SECURITY INVOKER afin que toutes les
-- politiques RLS de l'utilisateur courant s'appliquent strictement.
-- =============================================================================

-- 1. Compteur séquentiel de numéros de factures par entreprise et année
CREATE TABLE public.invoice_sequences (
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  fiscal_year INTEGER NOT NULL,
  last_number INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, fiscal_year)
);

ALTER TABLE public.invoice_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_sequences FORCE ROW LEVEL SECURITY;

CREATE POLICY "invoice_sequences_member_all" ON public.invoice_sequences
  FOR ALL
  USING (public.is_org_member(organization_id))
  WITH CHECK (
    public.is_org_member(organization_id)
    AND public.is_org_writable(organization_id)
  );

-- 2. Fonction atomique d'allocation de numéro définitif de facture (ex: FAC-2026-00001)
CREATE OR REPLACE FUNCTION public.allocate_invoice_number(
  p_org_id UUID,
  p_year INTEGER
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_next INTEGER;
BEGIN
  INSERT INTO public.invoice_sequences (organization_id, fiscal_year, last_number)
  VALUES (p_org_id, p_year, 1)
  ON CONFLICT (organization_id, fiscal_year)
  DO UPDATE SET
    last_number = public.invoice_sequences.last_number + 1,
    updated_at = now()
  RETURNING last_number INTO v_next;

  RETURN format('FAC-%s-%s', p_year, lpad(v_next::text, 5, '0'));
END;
$$;
