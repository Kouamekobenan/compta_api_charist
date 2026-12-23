-- =============================================================================
-- Migration 0013 : Santé base de données & Supervision des sessions actives Admin
-- Renvoie UNIQUEMENT des métriques système et métadonnées de session (auth.sessions),
-- JAMAIS le détail des écritures comptables ou métier des clients.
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
    RAISE EXCEPTION 'Accès refusé : rôle administrateur requis.' USING ERRCODE = '42501';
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
    RAISE EXCEPTION 'Accès refusé : rôle administrateur requis.' USING ERRCODE = '42501';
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
