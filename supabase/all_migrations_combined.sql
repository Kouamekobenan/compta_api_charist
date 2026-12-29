-- >>> 202612220001_extensions_and_enums.sql
-- =============================================================================
-- Migration 0001 : Extensions PostgreSQL & Types ENUM (SMT CÃ´te d'Ivoire - XOF)
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- RÃ´les d'entreprise
CREATE TYPE public.membership_role AS ENUM ('owner', 'employee', 'accountant');

-- Ã‰tat d'une entreprise
CREATE TYPE public.organization_status AS ENUM ('active', 'suspended', 'archived');

-- Supports de paiement (CÃ´te d'Ivoire)
CREATE TYPE public.payment_support_type AS ENUM (
  'cash',
  'bank',
  'orange_money',
  'mtn_momo',
  'moov_money',
  'wave',
  'other'
);

-- Exercices comptables
CREATE TYPE public.fiscal_year_status AS ENUM ('open', 'closed');

-- Journal de trÃ©sorerie
CREATE TYPE public.transaction_direction AS ENUM ('in', 'out');
CREATE TYPE public.transaction_status AS ENUM ('validated', 'reversed');

-- Nature comptable SMT pour le moteur de calcul
CREATE TYPE public.account_nature AS ENUM (
  'revenue',        -- Recettes d'exploitation (dans le rÃ©sultat)
  'expense',        -- DÃ©penses d'exploitation (dans le rÃ©sultat)
  'interest',       -- IntÃ©rÃªts d'emprunt (dans le rÃ©sultat)
  'equity_in',      -- Apports de l'exploitant (hors rÃ©sultat)
  'equity_out',     -- Retraits de l'exploitant (hors rÃ©sultat)
  'loan_in',        -- Encaissements d'emprunts (hors rÃ©sultat)
  'loan_repayment', -- Remboursements de capital (hors rÃ©sultat)
  'equipment',      -- Achats de matÃ©riel / immobilisations (hors rÃ©sultat)
  'transfer'        -- Transferts entre supports (hors rÃ©sultat)
);

-- Catalogue & Stock
CREATE TYPE public.stock_movement_type AS ENUM ('in', 'out', 'adjustment');

-- Commandes & Factures
CREATE TYPE public.order_status AS ENUM ('draft', 'confirmed', 'delivered', 'cancelled');
CREATE TYPE public.invoice_status AS ENUM ('draft', 'issued', 'paid', 'cancelled');
CREATE TYPE public.fne_status AS ENUM ('provisional', 'certifying', 'certified', 'rejected');

-- Abonnements & Paiements
CREATE TYPE public.subscription_status AS ENUM ('trial', 'active', 'past_due', 'expired', 'suspended');
CREATE TYPE public.payment_status AS ENUM ('pending', 'succeeded', 'failed', 'refunded');

-- File d'envoi d'emails
CREATE TYPE public.email_status AS ENUM ('pending', 'processing', 'sent', 'failed');


-- >>> 202612220002_core_tables.sql
-- =============================================================================
-- Migration 0002 : Tables socle (profiles, platform_admins, business_types,
--                  account_templates, organizations, memberships)
-- =============================================================================

-- 1. Profils utilisateurs (liÃ©s Ã  auth.users)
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

-- 2. Administrateurs de la plateforme (table sÃ©parÃ©e de profiles pour empÃªcher toute auto-Ã©lÃ©vation)
CREATE TABLE public.platform_admins (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('super_admin', 'admin', 'support')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Types de commerce gÃ©rÃ©s par l'admin
CREATE TABLE public.business_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. ModÃ¨les de plans de comptes SMT, versionnÃ©s par type de commerce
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

-- 6. Appartenance utilisateur <-> entreprise avec rÃ´le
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


-- >>> 202612220003_ledger_tables.sql
-- =============================================================================
-- Migration 0003 : Tables comptables SMT (accounts, payment_supports,
--                  fiscal_years, opening_balances, transactions, transfers, inventories)
-- Montants strictement en entiers XOF (BIGINT, sans dÃ©cimales)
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
  -- Une caisse ne peut jamais autoriser un solde nÃ©gatif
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

-- 10. Situation de dÃ©part (soldes d'ouverture) d'un exercice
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

-- 11. Journal des Ã©critures (immuable une fois validÃ©e : annulation par Ã©criture inverse liÃ©e)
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

-- 12. Transferts entre supports (deux Ã©critures liÃ©es hors rÃ©sultat)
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

-- 13. Inventaire de clÃ´ture (reportÃ© automatiquement au rÃ©sultat et au bilan)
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


-- >>> 202612220004_commercial_tables.sql
-- =============================================================================
-- Migration 0004 : Tables commerciales & FNE
-- (products, stock_movements, customers, suppliers, orders, order_lines,
--  invoices, invoice_lines, attachments, fne_exchange_logs)
-- =============================================================================

-- 14. Produits
CREATE TABLE public.products (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  sku TEXT,
  name TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'unitÃ©',
  sale_price_xof BIGINT NOT NULL DEFAULT 0 CHECK (sale_price_xof >= 0),
  purchase_price_xof BIGINT NOT NULL DEFAULT 0 CHECK (purchase_price_xof >= 0),
  current_stock NUMERIC(14, 3) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ
);

CREATE INDEX idx_products_org ON public.products (organization_id) WHERE deleted_at IS NULL;

-- 15. Mouvements de stock
CREATE TABLE public.stock_movements (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  movement_date DATE NOT NULL,
  type public.stock_movement_type NOT NULL,
  quantity NUMERIC(14, 3) NOT NULL CHECK (quantity <> 0),
  unit_cost_xof BIGINT NOT NULL DEFAULT 0 CHECK (unit_cost_xof >= 0),
  reference_type TEXT,
  reference_id UUID,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ
);

CREATE INDEX idx_stock_movements_org_prod ON public.stock_movements (organization_id, product_id);

-- 16. Clients
CREATE TABLE public.customers (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  address TEXT,
  tax_id TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ
);

CREATE INDEX idx_customers_org ON public.customers (organization_id) WHERE deleted_at IS NULL;

-- 17. Fournisseurs
CREATE TABLE public.suppliers (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  address TEXT,
  tax_id TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ
);

CREATE INDEX idx_suppliers_org ON public.suppliers (organization_id) WHERE deleted_at IS NULL;

-- 18. Commandes
CREATE TABLE public.orders (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  order_number TEXT,
  customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
  order_date DATE NOT NULL,
  status public.order_status NOT NULL DEFAULT 'draft',
  total_xof BIGINT NOT NULL DEFAULT 0 CHECK (total_xof >= 0),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ
);

CREATE INDEX idx_orders_org ON public.orders (organization_id) WHERE deleted_at IS NULL;

-- 19. Lignes de commande
CREATE TABLE public.order_lines (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  label TEXT NOT NULL,
  quantity NUMERIC(14, 3) NOT NULL CHECK (quantity > 0),
  unit_price_xof BIGINT NOT NULL CHECK (unit_price_xof >= 0),
  line_total_xof BIGINT NOT NULL CHECK (line_total_xof >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ
);

CREATE INDEX idx_order_lines_order ON public.order_lines (order_id);

-- 20. Factures (avec Ã©tat FNE DGI ivoirienne et numÃ©ro dÃ©finitif attribuÃ© Ã  la sync)
CREATE TABLE public.invoices (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  client_temp_number TEXT,
  invoice_number TEXT,
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
  issue_date DATE NOT NULL,
  due_date DATE,
  total_xof BIGINT NOT NULL DEFAULT 0 CHECK (total_xof >= 0),
  paid_xof BIGINT NOT NULL DEFAULT 0 CHECK (paid_xof >= 0),
  status public.invoice_status NOT NULL DEFAULT 'draft',
  fne_status public.fne_status NOT NULL DEFAULT 'provisional',
  fne_reference TEXT,
  fne_qr_payload TEXT,
  fne_certified_at TIMESTAMPTZ,
  fne_last_error TEXT,
  fne_retry_count INTEGER NOT NULL DEFAULT 0,
  fne_next_retry_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ,
  UNIQUE (organization_id, invoice_number)
);

CREATE INDEX idx_invoices_org ON public.invoices (organization_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_invoices_fne_queue ON public.invoices (fne_status, fne_next_retry_at)
  WHERE fne_status = 'certifying' AND deleted_at IS NULL;

-- 21. Lignes de facture
CREATE TABLE public.invoice_lines (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  invoice_id UUID NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  label TEXT NOT NULL,
  quantity NUMERIC(14, 3) NOT NULL CHECK (quantity > 0),
  unit_price_xof BIGINT NOT NULL CHECK (unit_price_xof >= 0),
  line_total_xof BIGINT NOT NULL CHECK (line_total_xof >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ
);

CREATE INDEX idx_invoice_lines_invoice ON public.invoice_lines (invoice_id);

-- 22. PiÃ¨ces justificatives (Supabase Storage)
CREATE TABLE public.attachments (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  storage_bucket TEXT NOT NULL DEFAULT 'attachments',
  storage_path TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0),
  uploaded_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ
);

CREATE INDEX idx_attachments_org_entity ON public.attachments (organization_id, entity_type, entity_id);

-- 23. Journal des Ã©changes FNE / DGI
CREATE TABLE public.fne_exchange_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  invoice_id UUID NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL,
  request_payload JSONB NOT NULL,
  response_payload JSONB,
  http_status INTEGER,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_fne_exchange_logs_invoice ON public.fne_exchange_logs (invoice_id, created_at DESC);


-- >>> 202612220005_saas_ops_tables.sql
-- =============================================================================
-- Migration 0005 : Tables SaaS & OpÃ©rations
-- (plans, subscriptions, payments, audit_logs, email_outbox, sync_operations)
-- =============================================================================

-- 24. Plans d'abonnement
CREATE TABLE public.plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  price_xof BIGINT NOT NULL CHECK (price_xof >= 0),
  billing_period_days INTEGER NOT NULL DEFAULT 30 CHECK (billing_period_days > 0),
  trial_days INTEGER NOT NULL DEFAULT 14 CHECK (trial_days >= 0),
  grace_period_days INTEGER NOT NULL DEFAULT 7 CHECK (grace_period_days >= 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 25. Abonnements par entreprise
CREATE TABLE public.subscriptions (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  plan_id UUID NOT NULL REFERENCES public.plans(id) ON DELETE RESTRICT,
  status public.subscription_status NOT NULL DEFAULT 'trial',
  starts_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  current_period_end TIMESTAMPTZ NOT NULL,
  grace_until TIMESTAMPTZ,
  offline_grace_days INTEGER NOT NULL DEFAULT 7,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ
);

CREATE INDEX idx_subscriptions_org ON public.subscriptions (organization_id, status);

-- 26. Paiements d'abonnement (idempotence via provider_transaction_id UNIQUE)
CREATE TABLE public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  subscription_id UUID NOT NULL REFERENCES public.subscriptions(id) ON DELETE RESTRICT,
  provider TEXT NOT NULL,
  provider_transaction_id TEXT NOT NULL UNIQUE,
  amount_xof BIGINT NOT NULL CHECK (amount_xof >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'XOF' CHECK (currency = 'XOF'),
  status public.payment_status NOT NULL DEFAULT 'pending',
  payment_method TEXT,
  paid_at TIMESTAMPTZ,
  verified_at TIMESTAMPTZ,
  raw_webhook_payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_payments_org ON public.payments (organization_id, created_at DESC);

-- 27. Journal d'audit (append-only)
CREATE TABLE public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES auth.users(id),
  actor_role TEXT NOT NULL,
  organization_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address INET,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_logs_org ON public.audit_logs (organization_id, created_at DESC);
CREATE INDEX idx_audit_logs_actor ON public.audit_logs (actor_id, created_at DESC);
CREATE INDEX idx_audit_logs_action ON public.audit_logs (action, created_at DESC);

-- 28. File d'envoi des emails transactionnels avec reprise automatique
CREATE TABLE public.email_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  to_email TEXT NOT NULL,
  template_key TEXT NOT NULL CHECK (
    template_key IN (
      'bienvenue',
      'rappel_echeance',
      'paiement_recu',
      'abonnement_expire',
      'suspension',
      'reactivation',
      'facture'
    )
  ),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status public.email_status NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  next_retry_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error TEXT,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_email_outbox_queue
  ON public.email_outbox (status, next_retry_at)
  WHERE status IN ('pending', 'failed');

-- 29. Journal d'idempotence des opÃ©rations de synchronisation hors connexion
CREATE TABLE public.sync_operations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  operation_id UUID NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id),
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('create', 'update', 'delete')),
  status TEXT NOT NULL CHECK (status IN ('applied', 'conflict', 'rejected')),
  response_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, operation_id)
);

CREATE INDEX idx_sync_operations_org ON public.sync_operations (organization_id, processed_at DESC);


-- >>> 202612220006_triggers_and_guards.sql
-- =============================================================================
-- Migration 0006 : Triggers techniques & garde-fous comptables
-- - updated_at automatique + incrÃ©ment de version sur les tables mÃ©tier
-- - ImmuabilitÃ© stricte des Ã©critures validÃ©es (transactions)
-- - Verrouillage en lecture seule d'un exercice clos (fiscal_years.status = 'closed')
-- - CrÃ©ation automatique du profil lors d'une inscription auth.users
-- =============================================================================

-- 1. Trigger updated_at simple
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 2. Trigger updated_at + version++ sur les tables mÃ©tier versionnÃ©es
CREATE OR REPLACE FUNCTION public.bump_version_and_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  NEW.version = OLD.version + 1;
  RETURN NEW;
END;
$$;

-- 3. ImmuabilitÃ© des transactions validÃ©es :
--    - DELETE physique interdit
--    - UPDATE interdit sur tous les champs comptables
--    - Seul le passage status 'validated' -> 'reversed' est autorisÃ©
CREATE OR REPLACE FUNCTION public.enforce_transaction_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Les Ã©critures comptables ne peuvent jamais Ãªtre supprimÃ©es ; crÃ©ez une Ã©criture inverse liÃ©e.';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'reversed' THEN
      RAISE EXCEPTION 'Une Ã©criture dÃ©jÃ  annulÃ©e est dÃ©finitivement figÃ©e.';
    END IF;

    IF NEW.status <> 'reversed'
      OR NEW.organization_id <> OLD.organization_id
      OR NEW.fiscal_year_id <> OLD.fiscal_year_id
      OR NEW.entry_date <> OLD.entry_date
      OR NEW.label <> OLD.label
      OR NEW.payment_support_id <> OLD.payment_support_id
      OR NEW.direction <> OLD.direction
      OR NEW.account_id <> OLD.account_id
      OR NEW.amount_xof <> OLD.amount_xof
      OR NEW.deleted_at IS NOT NULL
    THEN
      RAISE EXCEPTION 'Une Ã©criture validÃ©e ne peut pas Ãªtre modifiÃ©e ; utilisez une Ã©criture inverse liÃ©e.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_transactions_immutable
  BEFORE UPDATE OR DELETE ON public.transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_transaction_immutability();

-- 4. Interdire toute insertion/modification sur un exercice clos
CREATE OR REPLACE FUNCTION public.prevent_write_on_closed_fiscal_year()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_status public.fiscal_year_status;
BEGIN
  SELECT status INTO v_status
  FROM public.fiscal_years
  WHERE id = COALESCE(NEW.fiscal_year_id, OLD.fiscal_year_id);

  IF v_status = 'closed' THEN
    RAISE EXCEPTION 'Exercice comptable clos : aucune modification autorisÃ©e.';
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_transactions_closed_fy
  BEFORE INSERT OR UPDATE ON public.transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_write_on_closed_fiscal_year();

CREATE TRIGGER trg_transfers_closed_fy
  BEFORE INSERT OR UPDATE OR DELETE ON public.transfers
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_write_on_closed_fiscal_year();

CREATE TRIGGER trg_inventories_closed_fy
  BEFORE INSERT OR UPDATE OR DELETE ON public.inventories
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_write_on_closed_fiscal_year();

CREATE TRIGGER trg_opening_balances_closed_fy
  BEFORE INSERT OR UPDATE OR DELETE ON public.opening_balances
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_write_on_closed_fiscal_year();

-- 5. ImmuabilitÃ© du journal d'audit (append-only)
CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Le journal d''audit est immuable (append-only).';
END;
$$;

CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- 6. Application de updated_at / version++
DO $$
DECLARE
  v_table TEXT;
  v_versioned_tables TEXT[] := ARRAY[
    'organizations', 'memberships', 'accounts', 'payment_supports',
    'fiscal_years', 'opening_balances', 'transactions', 'transfers',
    'inventories', 'products', 'stock_movements', 'customers',
    'suppliers', 'orders', 'order_lines', 'invoices', 'invoice_lines',
    'attachments', 'subscriptions'
  ];
  v_simple_tables TEXT[] := ARRAY[
    'profiles', 'platform_admins', 'business_types', 'account_templates',
    'plans', 'payments', 'email_outbox'
  ];
BEGIN
  FOREACH v_table IN ARRAY v_versioned_tables LOOP
    EXECUTE format(
      'CREATE TRIGGER trg_%I_version BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.bump_version_and_updated_at();',
      v_table, v_table
    );
  END LOOP;

  FOREACH v_table IN ARRAY v_simple_tables LOOP
    EXECUTE format(
      'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
      v_table, v_table
    );
  END LOOP;
END;
$$;

-- 7. CrÃ©ation automatique du profil Ã  l'inscription dans auth.users
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, email, phone)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', ''),
    NEW.email,
    NULLIF(NEW.phone, '')
  )
  ON CONFLICT (id) DO UPDATE
    SET email = COALESCE(EXCLUDED.email, public.profiles.email),
        phone = COALESCE(EXCLUDED.phone, public.profiles.phone),
        updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_auth_user();


-- >>> 202612220007_rls_policies.sql
-- =============================================================================
-- Migration 0007 : Politiques RLS (Row Level Security) â€” SÃ©curitÃ© maximale
--
-- RÃˆGLES CRITIQUES :
-- 1. RLS activÃ©e ET forcÃ©e sur toutes les 29 tables.
-- 2. Un utilisateur ne lit/Ã©crit que les lignes des entreprises dont il est membre,
--    selon son rÃ´le (owner, employee, accountant).
-- 3. Si l'entreprise est suspendue/archivÃ©e ou l'abonnement expirÃ©/suspendu :
--    LECTURE ET EXPORT UNIQUEMENT (toute Ã©criture bloquÃ©e par is_org_writable()).
-- 4. L'administrateur de la plateforme n'a AUCUNE rÃ¨gle RLS sur :
--    transactions, transfers, inventories, orders, order_lines, invoices,
--    invoice_lines, customers, suppliers, products, stock_movements,
--    attachments, fne_exchange_logs, accounts, payment_supports,
--    fiscal_years, opening_balances.
-- =============================================================================

-- Helpers SECURITY DEFINER (search_path verrouillÃ©)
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
        -- AutorisÃ© si aucun abonnement encore initialisÃ© (crÃ©ation initiale)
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
-- 3. RÃ©fÃ©rentiels globaux : business_types, account_templates, plans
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
-- 5. Tables comptables & mÃ©tier sensibles â€” STRICTEMENT AUCUNE RÃˆGLE POUR L'ADMIN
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

-- Tables commerciales & piÃ¨ces jointes (STRICTEMENT AUCUNE POLITIQUE ADMIN)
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


-- >>> 202612220008_admin_stats_functions.sql
-- =============================================================================
-- Migration 0008 : Fonctions SQL statistiques pour l'espace Admin
-- Renvoient UNIQUEMENT des totaux / agrÃ©gats, JAMAIS le dÃ©tail d'une Ã©criture.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.admin_get_dashboard_stats()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result JSONB;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'AccÃ¨s refusÃ© : rÃ´le administrateur requis.' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'organizations_by_status', COALESCE((
      SELECT jsonb_object_agg(status::text, cnt)
      FROM (
        SELECT status, COUNT(*)::bigint AS cnt
        FROM public.organizations
        WHERE deleted_at IS NULL
        GROUP BY status
      ) s
    ), '{}'::jsonb),
    'organizations_by_business_type', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('code', bt.code, 'name', bt.name, 'count', cnt))
      FROM (
        SELECT business_type_id, COUNT(*)::bigint AS cnt
        FROM public.organizations
        WHERE deleted_at IS NULL
        GROUP BY business_type_id
      ) o
      JOIN public.business_types bt ON bt.id = o.business_type_id
    ), '[]'::jsonb),
    'signups_by_month', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('month', month_str, 'count', cnt) ORDER BY month_str)
      FROM (
        SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS month_str,
               COUNT(*)::bigint AS cnt
        FROM public.organizations
        WHERE deleted_at IS NULL
        GROUP BY 1
      ) m
    ), '[]'::jsonb),
    'active_subscriptions', (
      SELECT COUNT(*)::bigint
      FROM public.subscriptions
      WHERE deleted_at IS NULL AND status IN ('trial', 'active')
    ),
    'expired_subscriptions', (
      SELECT COUNT(*)::bigint
      FROM public.subscriptions
      WHERE deleted_at IS NULL AND status = 'expired'
    ),
    'subscription_revenue_xof', COALESCE((
      SELECT SUM(amount_xof)::bigint
      FROM public.payments
      WHERE status = 'succeeded'
    ), 0),
    'total_transactions_count', (
      SELECT COUNT(*)::bigint
      FROM public.transactions
      WHERE deleted_at IS NULL
    )
  ) INTO v_result;

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_organizations(
  p_limit INTEGER DEFAULT 50,
  p_offset INTEGER DEFAULT 0,
  p_status public.organization_status DEFAULT NULL,
  p_search TEXT DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  name TEXT,
  business_type_code TEXT,
  business_type_name TEXT,
  status public.organization_status,
  created_at TIMESTAMPTZ,
  subscription_status public.subscription_status,
  transactions_count BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'AccÃ¨s refusÃ© : rÃ´le administrateur requis.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    o.id,
    o.name,
    bt.code AS business_type_code,
    bt.name AS business_type_name,
    o.status,
    o.created_at,
    (
      SELECT s.status
      FROM public.subscriptions s
      WHERE s.organization_id = o.id AND s.deleted_at IS NULL
      ORDER BY s.created_at DESC
      LIMIT 1
    ) AS subscription_status,
    (
      SELECT COUNT(*)::bigint
      FROM public.transactions t
      WHERE t.organization_id = o.id AND t.deleted_at IS NULL
    ) AS transactions_count
  FROM public.organizations o
  JOIN public.business_types bt ON bt.id = o.business_type_id
  WHERE o.deleted_at IS NULL
    AND (p_status IS NULL OR o.status = p_status)
    AND (p_search IS NULL OR o.name ILIKE '%' || p_search || '%')
  ORDER BY o.created_at DESC
  LIMIT LEAST(GREATEST(p_limit, 1), 200)
  OFFSET GREATEST(p_offset, 0);
END;
$$;


-- >>> 202612220009_seed_defaults.sql
-- =============================================================================
-- Migration 0009 : DonnÃ©es initiales (business_types, account_templates v1 SMT
--                  incluant les codes 7C et 7D, plans d'abonnement initiaux)
-- =============================================================================

INSERT INTO public.business_types (code, name, description)
VALUES
  ('COMMERCE_GENERAL', 'Commerce gÃ©nÃ©ral', 'Achat et revente de marchandises (boutique, supÃ©rette, grossiste)'),
  ('SERVICES', 'Prestations de services', 'Artisans, agences, consultants, prestataires de services'),
  ('RESTAURATION', 'Restauration & Alimentation', 'Maquis, restaurants, boulangeries, traiteurs')
ON CONFLICT (code) DO NOTHING;

-- Plan de comptes SMT v1 pour Commerce gÃ©nÃ©ral (tous les codes SMT utilisables, y compris 7C et 7D)
WITH bt AS (
  SELECT id FROM public.business_types WHERE code = 'COMMERCE_GENERAL'
)
INSERT INTO public.account_templates (business_type_id, template_version, smt_code, label, nature)
SELECT bt.id, 1, v.smt_code, v.label, v.nature::public.account_nature
FROM bt
CROSS JOIN (
  VALUES
    ('70', 'Ventes de marchandises', 'revenue'),
    ('71', 'Prestations de services', 'revenue'),
    ('7C', 'Autres recettes d''exploitation (7C)', 'revenue'),
    ('7D', 'Subventions et produits divers (7D)', 'revenue'),
    ('60', 'Achats de marchandises', 'expense'),
    ('61', 'Transports', 'expense'),
    ('62', 'Services extÃ©rieurs (loyer, eau, Ã©lectricitÃ©, internet)', 'expense'),
    ('63', 'Autres services extÃ©rieurs', 'expense'),
    ('64', 'ImpÃ´ts et taxes', 'expense'),
    ('65', 'Autres dÃ©penses d''exploitation', 'expense'),
    ('66', 'Charges de personnel', 'expense'),
    ('67', 'IntÃ©rÃªts d''emprunts et frais financiers', 'interest'),
    ('10', 'Apports de l''exploitant', 'equity_in'),
    ('10R', 'Retraits de l''exploitant', 'equity_out'),
    ('16', 'Encaissement d''emprunt', 'loan_in'),
    ('16R', 'Remboursement capital d''emprunt', 'loan_repayment'),
    ('24', 'Achat de matÃ©riel et immobilisations', 'equipment'),
    ('58', 'Virements internes entre supports', 'transfer')
) AS v(smt_code, label, nature)
ON CONFLICT (business_type_id, template_version, smt_code) DO NOTHING;

-- Offre d'abonnement initiale (ajustable par l'admin)
INSERT INTO public.plans (code, name, description, price_xof, billing_period_days, trial_days, grace_period_days)
VALUES
  ('SMT_STANDARD', 'SMT Standard Mensuel', 'AccÃ¨s complet comptabilitÃ© SMT, synchronisation hors connexion et facturation', 5000, 30, 14, 7)
ON CONFLICT (code) DO NOTHING;


-- >>> 202612220010_sync_and_invoice_sequences.sql
-- =============================================================================
-- Migration 0010 : Synchronisation hors connexion transactionnelle &
--                  numÃ©rotation dÃ©finitive des factures Ã  la sync
--
-- IMPORTANT : process_sync_batch est SECURITY INVOKER afin que toutes les
-- politiques RLS de l'utilisateur courant s'appliquent strictement.
-- =============================================================================

-- 1. Compteur sÃ©quentiel de numÃ©ros de factures par entreprise et annÃ©e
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

-- 2. Fonction atomique d'allocation de numÃ©ro dÃ©finitif de facture (ex: FAC-2026-00001)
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


-- >>> 202612220011_role_grants.sql
-- =============================================================================
-- Migration 0011 : PrivilÃ¨ges PostgreSQL pour les rÃ´les Supabase
-- (RLS reste activÃ©e et forcÃ©e sur toutes les tables : ces GRANT autorisent
--  uniquement PostgREST Ã  Ã©valuer les politiques RLS pour authenticated / service_role)
-- =============================================================================

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;

-- Recharger le cache de schÃ©ma PostgREST
NOTIFY pgrst, 'reload schema';


-- >>> 202612220012_business_types_seed_and_public_read.sql
-- =============================================================================
-- Migration 0012 : Types de commerce SMT (5 types de base + show_stock_by_default
--                  + lecture publique pour le parcours d'onboarding)
-- =============================================================================

ALTER TABLE public.business_types
  ADD COLUMN IF NOT EXISTS show_stock_by_default BOOLEAN NOT NULL DEFAULT true;

-- 5 types SMT de base (vente en ligne, boutique, restauration, artisanat, services)
INSERT INTO public.business_types (code, name, description, show_stock_by_default, is_active)
VALUES
  ('VENTE_EN_LIGNE', 'Vente en ligne', 'E-commerce, vente sur rÃ©seaux sociaux, livraison', true, true),
  ('BOUTIQUE', 'Boutique', 'Commerce de dÃ©tail, supÃ©rette, magasin, grossiste', true, true),
  ('RESTAURATION', 'Restauration', 'Maquis, restaurants, boulangeries, traiteurs, alimentation', true, true),
  ('ARTISANAT', 'Artisanat', 'Atelier, couture, menuiserie, mÃ©canique, fabrication', true, true),
  ('SERVICES', 'Services', 'Prestations de services, agences, consultants, professions libÃ©rales', false, true)
ON CONFLICT (code) DO UPDATE
  SET name = EXCLUDED.name,
      description = EXCLUDED.description,
      show_stock_by_default = EXCLUDED.show_stock_by_default,
      is_active = true,
      updated_at = now();

-- Autoriser la lecture publique (anon + authenticated) des types de commerce actifs
GRANT SELECT ON public.business_types TO anon;

DROP POLICY IF EXISTS "business_types_select_public" ON public.business_types;
CREATE POLICY "business_types_select_public" ON public.business_types
  FOR SELECT USING (is_active = true);

NOTIFY pgrst, 'reload schema';


-- >>> 202612220013_admin_health_and_sessions.sql
-- =============================================================================
-- Migration 0013 : SantÃ© base de donnÃ©es & Supervision des sessions actives Admin
-- Renvoie UNIQUEMENT des mÃ©triques systÃ¨me et mÃ©tadonnÃ©es de session (auth.sessions),
-- JAMAIS le dÃ©tail des Ã©critures comptables ou mÃ©tier des clients.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.admin_get_system_health()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_result JSONB;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'AccÃ¨s refusÃ© : rÃ´le administrateur requis.' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'db_status', 'up',
    'db_time', now(),
    'db_size_bytes', pg_database_size(current_database()),
    'db_size_pretty', pg_size_pretty(pg_database_size(current_database())),
    'active_db_connections', (
      SELECT COUNT(*)::int
      FROM pg_stat_activity
      WHERE datname = current_database()
    ),
    'total_users', (
      SELECT COUNT(*)::bigint FROM auth.users
    ),
    'active_sessions_total', (
      SELECT COUNT(*)::bigint
      FROM auth.sessions
      WHERE not_after IS NULL OR not_after > now()
    ),
    'online_users_last_15m', (
      SELECT COUNT(DISTINCT user_id)::bigint
      FROM auth.sessions
      WHERE updated_at >= now() - interval '15 minutes'
        AND (not_after IS NULL OR not_after > now())
    ),
    'active_users_last_24h', (
      SELECT COUNT(DISTINCT user_id)::bigint
      FROM auth.sessions
      WHERE updated_at >= now() - interval '24 hours'
    ),
    'email_outbox_pending', (
      SELECT COUNT(*)::bigint
      FROM public.email_outbox
      WHERE status = 'pending'
    ),
    'email_outbox_failed', (
      SELECT COUNT(*)::bigint
      FROM public.email_outbox
      WHERE status = 'failed'
    )
  ) INTO v_result;

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_active_sessions(
  p_online_window_minutes INTEGER DEFAULT 15,
  p_limit INTEGER DEFAULT 100
)
RETURNS TABLE (
  session_id UUID,
  user_id UUID,
  email TEXT,
  full_name TEXT,
  is_online BOOLEAN,
  connected_at TIMESTAMPTZ,
  last_activity_at TIMESTAMPTZ,
  session_duration_seconds BIGINT,
  last_sign_in_at TIMESTAMPTZ,
  aal TEXT,
  ip_address TEXT,
  user_agent TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_window INTERVAL;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'AccÃ¨s refusÃ© : rÃ´le administrateur requis.' USING ERRCODE = '42501';
  END IF;

  v_window := make_interval(mins => LEAST(GREATEST(p_online_window_minutes, 1), 1440));

  RETURN QUERY
  SELECT
    s.id AS session_id,
    s.user_id,
    u.email::text AS email,
    COALESCE(p.full_name, u.raw_user_meta_data ->> 'full_name', '')::text AS full_name,
    (s.updated_at >= now() - v_window) AS is_online,
    s.created_at AS connected_at,
    s.updated_at AS last_activity_at,
    GREATEST(EXTRACT(EPOCH FROM (now() - s.created_at))::bigint, 0) AS session_duration_seconds,
    u.last_sign_in_at,
    s.aal::text AS aal,
    s.ip::text AS ip_address,
    s.user_agent::text AS user_agent
  FROM auth.sessions s
  JOIN auth.users u ON u.id = s.user_id
  LEFT JOIN public.profiles p ON p.id = s.user_id
  WHERE s.not_after IS NULL OR s.not_after > now()
  ORDER BY s.updated_at DESC
  LIMIT LEAST(GREATEST(p_limit, 1), 500);
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_get_system_health() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_list_active_sessions(INTEGER, INTEGER) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';


-- >>> 202612230014_organization_invitations.sql
-- =============================================================================
-- Migration 0014 : Invitations de membres par e-mail (organization_invitations)
-- + ajout du modÃ¨le d'email 'invitation_membre' dans email_outbox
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

-- RÃ©servÃ© strictement au propriÃ©taire (owner) de l'entreprise ; aucune rÃ¨gle admin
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

-- Autoriser le modÃ¨le 'invitation_membre' dans email_outbox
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


-- >>> 202612280015_planned_expenses.sql
-- =============================================================================
-- Migration 0015 : DÃ©penses prÃ©visionnelles (planned_expenses)
-- SÃ©parÃ©es de `transactions` pour ne jamais fausser la trÃ©sorerie rÃ©elle SMT
-- tant que l'utilisateur n'a pas confirmÃ© le paiement.
-- RÃ©currences supportÃ©es : none, daily, weekly, monthly, quarterly, yearly.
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

-- Politiques RLS membres uniquement â€” STRICTEMENT AUCUNE RÃˆGLE POUR L'ADMIN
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


-- >>> 202612290016_organization_spending_limits.sql
-- =============================================================================
-- Migration 0016 : Plafonds de dÃ©penses (organization_spending_limits)
-- SÃ©parÃ©s de `planned_expenses` afin qu'un plafond journalier/hebdomadaire/mensuel
-- ne passe JAMAIS en "retard" (overdue) et ne rÃ©duise pas la trÃ©sorerie disponible.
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

-- Ã‰criture : owner et accountant uniquement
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

