-- =============================================================================
-- Migration 0009 : Données initiales (business_types, account_templates v1 SMT
--                  incluant les codes 7C et 7D, plans d'abonnement initiaux)
-- =============================================================================

INSERT INTO public.business_types (code, name, description)
VALUES
  ('COMMERCE_GENERAL', 'Commerce général', 'Achat et revente de marchandises (boutique, supérette, grossiste)'),
  ('SERVICES', 'Prestations de services', 'Artisans, agences, consultants, prestataires de services'),
  ('RESTAURATION', 'Restauration & Alimentation', 'Maquis, restaurants, boulangeries, traiteurs')
ON CONFLICT (code) DO NOTHING;

-- Plan de comptes SMT v1 pour Commerce général (tous les codes SMT utilisables, y compris 7C et 7D)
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
    ('62', 'Services extérieurs (loyer, eau, électricité, internet)', 'expense'),
    ('63', 'Autres services extérieurs', 'expense'),
    ('64', 'Impôts et taxes', 'expense'),
    ('65', 'Autres dépenses d''exploitation', 'expense'),
    ('66', 'Charges de personnel', 'expense'),
    ('67', 'Intérêts d''emprunts et frais financiers', 'interest'),
    ('10', 'Apports de l''exploitant', 'equity_in'),
    ('10R', 'Retraits de l''exploitant', 'equity_out'),
    ('16', 'Encaissement d''emprunt', 'loan_in'),
    ('16R', 'Remboursement capital d''emprunt', 'loan_repayment'),
    ('24', 'Achat de matériel et immobilisations', 'equipment'),
    ('58', 'Virements internes entre supports', 'transfer')
) AS v(smt_code, label, nature)
ON CONFLICT (business_type_id, template_version, smt_code) DO NOTHING;

-- Offre d'abonnement initiale (ajustable par l'admin)
INSERT INTO public.plans (code, name, description, price_xof, billing_period_days, trial_days, grace_period_days)
VALUES
  ('SMT_STANDARD', 'SMT Standard Mensuel', 'Accès complet comptabilité SMT, synchronisation hors connexion et facturation', 5000, 30, 14, 7)
ON CONFLICT (code) DO NOTHING;
