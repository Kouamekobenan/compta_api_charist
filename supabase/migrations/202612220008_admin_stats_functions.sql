-- =============================================================================
-- Migration 0008 : Fonctions SQL statistiques pour l'espace Admin
-- Renvoient UNIQUEMENT des totaux / agrégats, JAMAIS le détail d'une écriture.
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
    RAISE EXCEPTION 'Accès refusé : rôle administrateur requis.' USING ERRCODE = '42501';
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
    RAISE EXCEPTION 'Accès refusé : rôle administrateur requis.' USING ERRCODE = '42501';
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
