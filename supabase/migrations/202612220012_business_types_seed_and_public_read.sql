-- =============================================================================
-- Migration 0012 : Types de commerce SMT (5 types de base + show_stock_by_default
--                  + lecture publique pour le parcours d'onboarding)
-- =============================================================================

ALTER TABLE public.business_types
  ADD COLUMN IF NOT EXISTS show_stock_by_default BOOLEAN NOT NULL DEFAULT true;

-- 5 types SMT de base (vente en ligne, boutique, restauration, artisanat, services)
INSERT INTO public.business_types (code, name, description, show_stock_by_default, is_active)
VALUES
  ('VENTE_EN_LIGNE', 'Vente en ligne', 'E-commerce, vente sur réseaux sociaux, livraison', true, true),
  ('BOUTIQUE', 'Boutique', 'Commerce de détail, supérette, magasin, grossiste', true, true),
  ('RESTAURATION', 'Restauration', 'Maquis, restaurants, boulangeries, traiteurs, alimentation', true, true),
  ('ARTISANAT', 'Artisanat', 'Atelier, couture, menuiserie, mécanique, fabrication', true, true),
  ('SERVICES', 'Services', 'Prestations de services, agences, consultants, professions libérales', false, true)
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
