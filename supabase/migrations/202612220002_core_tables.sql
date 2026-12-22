-- =============================================================================
-- Migration 0002 : Tables socle (profiles, platform_admins, business_types,
--                  account_templates, organizations, memberships)
-- =============================================================================

-- 1. Profils utilisateurs (liés à auth.users)
-- phone est nullable afin de ne jamais bloquer la connexion par email tant qu'un fournisseur SMS n'est pas actif
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL DEFAULT '',
  email TEXT UNIQUE,
  phone TEXT UNIQUE,
  phone_verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT profiles_contact_check CHECK (email IS NOT NULL OR phone IS NOT NULL)
);

-- 2. Administrateurs de la plateforme (table séparée de profiles pour empêcher toute auto-élévation)
CREATE TABLE public.platform_admins (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('super_admin', 'admin', 'support')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Types de commerce gérés par l'admin
CREATE TABLE public.business_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Modèles de plans de comptes SMT, versionnés par type de commerce
-- Une nouvelle version ne modifie jamais les entreprises existantes sans action explicite
CREATE TABLE public.account_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_type_id UUID NOT NULL REFERENCES public.business_types(id) ON DELETE RESTRICT,
  template_version INTEGER NOT NULL CHECK (template_version >= 1),
  smt_code TEXT NOT NULL,
  label TEXT NOT NULL,
  nature public.account_nature NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_type_id, template_version, smt_code)
);

CREATE INDEX idx_account_templates_bt_ver
  ON public.account_templates (business_type_id, template_version);

-- 5. Entreprises
CREATE TABLE public.organizations (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  business_type_id UUID NOT NULL REFERENCES public.business_types(id) ON DELETE RESTRICT,
  account_template_version INTEGER NOT NULL DEFAULT 1,
  currency CHAR(3) NOT NULL DEFAULT 'XOF' CHECK (currency = 'XOF'),
  status public.organization_status NOT NULL DEFAULT 'active',
  suspended_reason TEXT,
  suspended_at TIMESTAMPTZ,
  archived_at TIMESTAMPTZ,
  tax_regime TEXT,
  rccm TEXT,
  ncc TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ
);

CREATE INDEX idx_organizations_status ON public.organizations (status) WHERE deleted_at IS NULL;

-- 6. Appartenance utilisateur <-> entreprise avec rôle
CREATE TABLE public.memberships (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.membership_role NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ,
  UNIQUE (organization_id, user_id)
);

CREATE INDEX idx_memberships_user ON public.memberships (user_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_memberships_org ON public.memberships (organization_id) WHERE deleted_at IS NULL;
