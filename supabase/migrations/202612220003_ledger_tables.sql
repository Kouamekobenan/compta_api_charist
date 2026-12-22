-- =============================================================================
-- Migration 0003 : Tables comptables SMT (accounts, payment_supports,
--                  fiscal_years, opening_balances, transactions, transfers, inventories)
-- Montants strictement en entiers XOF (BIGINT, sans décimales)
-- =============================================================================

-- 7. Plan de comptes d'une entreprise (tous codes SMT utilisables, y compris 7C et 7D)
CREATE TABLE public.accounts (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  smt_code TEXT NOT NULL,
  label TEXT NOT NULL,
  nature public.account_nature NOT NULL,
  template_id UUID REFERENCES public.account_templates(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ,
  UNIQUE (organization_id, smt_code)
);

CREATE INDEX idx_accounts_org ON public.accounts (organization_id) WHERE deleted_at IS NULL;

-- 8. Supports de paiement (Caisse, Banque, Orange Money, MTN MoMo, Moov Money, Wave)
CREATE TABLE public.payment_supports (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type public.payment_support_type NOT NULL,
  allow_negative BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ,
  -- Une caisse ne peut jamais autoriser un solde négatif
  CONSTRAINT payment_supports_cash_no_negative CHECK (type <> 'cash' OR allow_negative = false)
);

CREATE INDEX idx_payment_supports_org ON public.payment_supports (organization_id) WHERE deleted_at IS NULL;

-- 9. Exercices comptables
CREATE TABLE public.fiscal_years (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status public.fiscal_year_status NOT NULL DEFAULT 'open',
  closed_at TIMESTAMPTZ,
  closed_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ,
  CONSTRAINT fiscal_years_dates_valid CHECK (end_date >= start_date)
);

CREATE INDEX idx_fiscal_years_org ON public.fiscal_years (organization_id) WHERE deleted_at IS NULL;

-- 10. Situation de départ (soldes d'ouverture) d'un exercice
CREATE TABLE public.opening_balances (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  fiscal_year_id UUID NOT NULL REFERENCES public.fiscal_years(id) ON DELETE CASCADE,
  opening_capital_xof BIGINT NOT NULL DEFAULT 0,
  -- Map { "<payment_support_id>": <montant_entier_xof> }
  opening_cash_by_support JSONB NOT NULL DEFAULT '{}'::jsonb,
  opening_stock_xof BIGINT NOT NULL DEFAULT 0 CHECK (opening_stock_xof >= 0),
  opening_receivables_xof BIGINT NOT NULL DEFAULT 0 CHECK (opening_receivables_xof >= 0),
  opening_payables_xof BIGINT NOT NULL DEFAULT 0 CHECK (opening_payables_xof >= 0),
  opening_equipment_xof BIGINT NOT NULL DEFAULT 0 CHECK (opening_equipment_xof >= 0),
  opening_loans_xof BIGINT NOT NULL DEFAULT 0 CHECK (opening_loans_xof >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ,
  UNIQUE (organization_id, fiscal_year_id)
);

-- 11. Journal des écritures (immuable une fois validée : annulation par écriture inverse liée)
CREATE TABLE public.transactions (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  fiscal_year_id UUID NOT NULL REFERENCES public.fiscal_years(id) ON DELETE RESTRICT,
  entry_date DATE NOT NULL,
  server_recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  piece_number TEXT,
  label TEXT NOT NULL,
  payment_support_id UUID NOT NULL REFERENCES public.payment_supports(id) ON DELETE RESTRICT,
  direction public.transaction_direction NOT NULL,
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  amount_xof BIGINT NOT NULL CHECK (amount_xof > 0),
  status public.transaction_status NOT NULL DEFAULT 'validated',
  reversal_of_id UUID REFERENCES public.transactions(id) ON DELETE RESTRICT,
  transfer_id UUID,
  invoice_id UUID,
  customer_id UUID,
  supplier_id UUID,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ
);

CREATE INDEX idx_transactions_org_fy ON public.transactions (organization_id, fiscal_year_id, entry_date);
CREATE INDEX idx_transactions_org_updated ON public.transactions (organization_id, updated_at);
CREATE UNIQUE INDEX idx_transactions_unique_reversal
  ON public.transactions (reversal_of_id)
  WHERE reversal_of_id IS NOT NULL;

-- 12. Transferts entre supports (deux écritures liées hors résultat)
CREATE TABLE public.transfers (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  fiscal_year_id UUID NOT NULL REFERENCES public.fiscal_years(id) ON DELETE RESTRICT,
  transfer_date DATE NOT NULL,
  from_support_id UUID NOT NULL REFERENCES public.payment_supports(id) ON DELETE RESTRICT,
  to_support_id UUID NOT NULL REFERENCES public.payment_supports(id) ON DELETE RESTRICT,
  amount_xof BIGINT NOT NULL CHECK (amount_xof > 0),
  label TEXT NOT NULL,
  out_transaction_id UUID REFERENCES public.transactions(id) ON DELETE RESTRICT,
  in_transaction_id UUID REFERENCES public.transactions(id) ON DELETE RESTRICT,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ,
  CONSTRAINT transfers_distinct_supports CHECK (from_support_id <> to_support_id)
);

CREATE INDEX idx_transfers_org_fy ON public.transfers (organization_id, fiscal_year_id);

-- 13. Inventaire de clôture (reporté automatiquement au résultat et au bilan)
CREATE TABLE public.inventories (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  fiscal_year_id UUID NOT NULL REFERENCES public.fiscal_years(id) ON DELETE RESTRICT,
  inventory_date DATE NOT NULL,
  closing_stock_xof BIGINT NOT NULL DEFAULT 0 CHECK (closing_stock_xof >= 0),
  closing_receivables_xof BIGINT NOT NULL DEFAULT 0 CHECK (closing_receivables_xof >= 0),
  closing_payables_xof BIGINT NOT NULL DEFAULT 0 CHECK (closing_payables_xof >= 0),
  closing_equipment_xof BIGINT NOT NULL DEFAULT 0 CHECK (closing_equipment_xof >= 0),
  depreciation_xof BIGINT NOT NULL DEFAULT 0 CHECK (depreciation_xof >= 0),
  closing_loans_xof BIGINT NOT NULL DEFAULT 0 CHECK (closing_loans_xof >= 0),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ,
  UNIQUE (organization_id, fiscal_year_id)
);
