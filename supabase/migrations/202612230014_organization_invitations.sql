-- =============================================================================
-- Migration 0014 : Invitations de membres par e-mail (organization_invitations)
-- + ajout du modèle d'email 'invitation_membre' dans email_outbox
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.organization_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT,
  role public.membership_role NOT NULL DEFAULT 'employee',
  token_hash TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'cancelled', 'expired')),
  invited_by UUID NOT NULL REFERENCES auth.users(id),
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_org_invitations_org_status
  ON public.organization_invitations (organization_id, status);

CREATE INDEX IF NOT EXISTS idx_org_invitations_email_pending
  ON public.organization_invitations (lower(email))
  WHERE status = 'pending';

CREATE TRIGGER trg_organization_invitations_updated_at
  BEFORE UPDATE ON public.organization_invitations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.organization_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_invitations FORCE ROW LEVEL SECURITY;

-- Réservé strictement au propriétaire (owner) de l'entreprise ; aucune règle admin
CREATE POLICY "org_invitations_select_owner" ON public.organization_invitations
  FOR SELECT USING (
    public.has_org_role(organization_id, ARRAY['owner']::public.membership_role[])
  );

CREATE POLICY "org_invitations_insert_owner" ON public.organization_invitations
  FOR INSERT WITH CHECK (
    public.has_org_role(organization_id, ARRAY['owner']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  );

CREATE POLICY "org_invitations_update_owner" ON public.organization_invitations
  FOR UPDATE
  USING (
    public.has_org_role(organization_id, ARRAY['owner']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  )
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['owner']::public.membership_role[])
    AND public.is_org_writable(organization_id)
  );

-- Autoriser le modèle 'invitation_membre' dans email_outbox
ALTER TABLE public.email_outbox
  DROP CONSTRAINT IF EXISTS email_outbox_template_key_check;

ALTER TABLE public.email_outbox
  ADD CONSTRAINT email_outbox_template_key_check CHECK (
    template_key IN (
      'bienvenue',
      'rappel_echeance',
      'paiement_recu',
      'abonnement_expire',
      'suspension',
      'reactivation',
      'facture',
      'invitation_membre'
    )
  );

GRANT ALL PRIVILEGES ON TABLE public.organization_invitations TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.organization_invitations TO authenticated;

NOTIFY pgrst, 'reload schema';
