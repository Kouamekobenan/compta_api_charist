-- =============================================================================
-- Migration 0011 : Privilèges PostgreSQL pour les rôles Supabase
-- (RLS reste activée et forcée sur toutes les tables : ces GRANT autorisent
--  uniquement PostgREST à évaluer les politiques RLS pour authenticated / service_role)
-- =============================================================================

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;

-- Recharger le cache de schéma PostgREST
NOTIFY pgrst, 'reload schema';
