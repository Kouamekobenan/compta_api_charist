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
  unit TEXT NOT NULL DEFAULT 'unité',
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

-- 20. Factures (avec état FNE DGI ivoirienne et numéro définitif attribué à la sync)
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

-- 22. Pièces justificatives (Supabase Storage)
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

-- 23. Journal des échanges FNE / DGI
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
