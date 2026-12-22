-- =============================================================================
-- Migration 0001 : Extensions PostgreSQL & Types ENUM (SMT Côte d'Ivoire - XOF)
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Rôles d'entreprise
CREATE TYPE public.membership_role AS ENUM ('owner', 'employee', 'accountant');

-- État d'une entreprise
CREATE TYPE public.organization_status AS ENUM ('active', 'suspended', 'archived');

-- Supports de paiement (Côte d'Ivoire)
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

-- Journal de trésorerie
CREATE TYPE public.transaction_direction AS ENUM ('in', 'out');
CREATE TYPE public.transaction_status AS ENUM ('validated', 'reversed');

-- Nature comptable SMT pour le moteur de calcul
CREATE TYPE public.account_nature AS ENUM (
  'revenue',        -- Recettes d'exploitation (dans le résultat)
  'expense',        -- Dépenses d'exploitation (dans le résultat)
  'interest',       -- Intérêts d'emprunt (dans le résultat)
  'equity_in',      -- Apports de l'exploitant (hors résultat)
  'equity_out',     -- Retraits de l'exploitant (hors résultat)
  'loan_in',        -- Encaissements d'emprunts (hors résultat)
  'loan_repayment', -- Remboursements de capital (hors résultat)
  'equipment',      -- Achats de matériel / immobilisations (hors résultat)
  'transfer'        -- Transferts entre supports (hors résultat)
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
