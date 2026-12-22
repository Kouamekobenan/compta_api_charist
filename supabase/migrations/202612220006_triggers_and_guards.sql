-- =============================================================================
-- Migration 0006 : Triggers techniques & garde-fous comptables
-- - updated_at automatique + incrément de version sur les tables métier
-- - Immuabilité stricte des écritures validées (transactions)
-- - Verrouillage en lecture seule d'un exercice clos (fiscal_years.status = 'closed')
-- - Création automatique du profil lors d'une inscription auth.users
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

-- 2. Trigger updated_at + version++ sur les tables métier versionnées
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

-- 3. Immuabilité des transactions validées :
--    - DELETE physique interdit
--    - UPDATE interdit sur tous les champs comptables
--    - Seul le passage status 'validated' -> 'reversed' est autorisé
CREATE OR REPLACE FUNCTION public.enforce_transaction_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Les écritures comptables ne peuvent jamais être supprimées ; créez une écriture inverse liée.';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'reversed' THEN
      RAISE EXCEPTION 'Une écriture déjà annulée est définitivement figée.';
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
      RAISE EXCEPTION 'Une écriture validée ne peut pas être modifiée ; utilisez une écriture inverse liée.';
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
    RAISE EXCEPTION 'Exercice comptable clos : aucune modification autorisée.';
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

-- 5. Immuabilité du journal d'audit (append-only)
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

-- 7. Création automatique du profil à l'inscription dans auth.users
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
