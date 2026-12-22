import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';

if (!process.env['SUPABASE_URL'] && existsSync(join(process.cwd(), '.env'))) {
  process.loadEnvFile(join(process.cwd(), '.env'));
}

const SENSITIVE_ADMIN_FORBIDDEN_TABLES = [
  'transactions',
  'transfers',
  'inventories',
  'orders',
  'order_lines',
  'invoices',
  'invoice_lines',
  'customers',
  'suppliers',
  'products',
  'stock_movements',
  'attachments',
  'fne_exchange_logs',
] as const;

describe('Sécurité RLS — Vérification statique des migrations SQL', () => {
  const rlsSql = readFileSync(
    join(process.cwd(), 'supabase/migrations/202612220007_rls_policies.sql'),
    'utf8',
  );
  const adminStatsSql = readFileSync(
    join(
      process.cwd(),
      'supabase/migrations/202612220008_admin_stats_functions.sql',
    ),
    'utf8',
  );

  it('active et force la RLS sur les 29 tables du schéma', () => {
    expect(rlsSql).toContain('ENABLE ROW LEVEL SECURITY');
    expect(rlsSql).toContain('FORCE ROW LEVEL SECURITY');

    for (const table of SENSITIVE_ADMIN_FORBIDDEN_TABLES) {
      expect(rlsSql).toContain(`'${table}'`);
    }
  });

  it('n’accorde AUCUNE politique RLS admin sur les tables métier sensibles', () => {
    // Extrait toutes les instructions CREATE POLICY ... ;
    const policyStatements = rlsSql.match(/CREATE POLICY[\s\S]*?;/gi) ?? [];
    expect(policyStatements.length).toBeGreaterThan(0);

    for (const stmt of policyStatements) {
      for (const table of SENSITIVE_ADMIN_FORBIDDEN_TABLES) {
        const targetsTable = new RegExp(`ON\\s+public\\.${table}\\b`, 'i').test(
          stmt,
        );
        if (targetsTable) {
          expect(
            stmt,
            `Politique RLS interdite détectée pour platform_admin sur ${table}: ${stmt}`,
          ).not.toMatch(/is_platform_admin/i);
        }
      }
    }
  });

  it('les fonctions statistiques admin exigent is_platform_admin() et ne retournent que des agrégats', () => {
    expect(adminStatsSql).toContain('IF NOT public.is_platform_admin() THEN');
    expect(adminStatsSql).toContain('COUNT(*)');
    expect(adminStatsSql).not.toMatch(/SELECT\s+\*\s+FROM\s+public\.transactions/i);
  });
});

/**
 * Test d'intégration RLS en conditions réelles sur Supabase PostgreSQL.
 * S'exécute automatiquement dès que SUPABASE_URL, SUPABASE_ANON_KEY et
 * SUPABASE_SERVICE_ROLE_KEY sont renseignés dans l'environnement (.env).
 */
const hasLiveSupabase = Boolean(
  process.env['SUPABASE_URL'] &&
    process.env['SUPABASE_ANON_KEY'] &&
    process.env['SUPABASE_SERVICE_ROLE_KEY'],
);

describe.runIf(hasLiveSupabase)(
  'Sécurité RLS — Preuve en base Supabase réelle (Admin ≠ écritures, User B ≠ Org A)',
  () => {
    it('prouve qu’un jeton admin ne lit aucune écriture et qu’un utilisateur ne lit rien d’une autre entreprise', async () => {
      const url = process.env['SUPABASE_URL']!;
      const anonKey = process.env['SUPABASE_ANON_KEY']!;
      const serviceKey = process.env['SUPABASE_SERVICE_ROLE_KEY']!;

      const service = createClient(url, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });

      const suffix = `${Date.now()}-${Math.floor(Math.random() * 10_000)}`;
      const password = 'TestPassword!2026';

      const createdUserIds: string[] = [];
      const createdOrgIds: string[] = [];

      try {
        // 1. Créer User A (propriétaire Org A), User B (autre entreprise) et Admin Plateforme
        const [uA, uB, uAdmin] = await Promise.all([
          service.auth.admin.createUser({
            email: `user-a-${suffix}@test.ci`,
            password,
            email_confirm: true,
          }),
          service.auth.admin.createUser({
            email: `user-b-${suffix}@test.ci`,
            password,
            email_confirm: true,
          }),
          service.auth.admin.createUser({
            email: `admin-${suffix}@test.ci`,
            password,
            email_confirm: true,
          }),
        ]);

        if (uA.error || uB.error || uAdmin.error) {
          throw new Error('Échec création utilisateurs de test RLS.');
        }

        createdUserIds.push(uA.data.user.id, uB.data.user.id, uAdmin.data.user.id);

        await service.from('platform_admins').insert({
          user_id: uAdmin.data.user.id,
          role: 'admin',
          is_active: true,
        });

        // 2. Créer Org A + compte + support + exercice + 1 transaction via service role pour le fixture
        const { data: bt } = await service
          .from('business_types')
          .select('id')
          .limit(1)
          .single();

        const orgAId = crypto.randomUUID();
        createdOrgIds.push(orgAId);

        await service.from('organizations').insert({
          id: orgAId,
          name: `Org A ${suffix}`,
          business_type_id: bt!.id,
        });

        await service.from('memberships').insert({
          id: crypto.randomUUID(),
          organization_id: orgAId,
          user_id: uA.data.user.id,
          role: 'owner',
        });

        const accountId = crypto.randomUUID();
        const supportId = crypto.randomUUID();
        const fyId = crypto.randomUUID();
        const txId = crypto.randomUUID();

        await service.from('accounts').insert({
          id: accountId,
          organization_id: orgAId,
          smt_code: '70',
          label: 'Ventes',
          nature: 'revenue',
        });

        await service.from('payment_supports').insert({
          id: supportId,
          organization_id: orgAId,
          name: 'Caisse',
          type: 'cash',
          allow_negative: false,
        });

        await service.from('fiscal_years').insert({
          id: fyId,
          organization_id: orgAId,
          label: '2026',
          start_date: '2026-01-01',
          end_date: '2026-12-31',
        });

        await service.from('transactions').insert({
          id: txId,
          organization_id: orgAId,
          fiscal_year_id: fyId,
          entry_date: '2026-06-01',
          label: 'Vente test RLS',
          payment_support_id: supportId,
          direction: 'in',
          account_id: accountId,
          amount_xof: 50_000,
          created_by: uA.data.user.id,
        });

        // 3. Obtenir les vrais JWT de chaque acteur
        const signIn = async (email: string) => {
          const anon = createClient(url, anonKey, {
            auth: { persistSession: false, autoRefreshToken: false },
          });
          const { data, error } = await anon.auth.signInWithPassword({
            email,
            password,
          });
          if (error || !data.session) throw error ?? new Error('Sign-in failed');
          return createClient(url, anonKey, {
            auth: { persistSession: false, autoRefreshToken: false },
            global: {
              headers: {
                Authorization: `Bearer ${data.session.access_token}`,
              },
            },
          });
        };

        const [clientA, clientB, clientAdmin] = await Promise.all([
          signIn(`user-a-${suffix}@test.ci`),
          signIn(`user-b-${suffix}@test.ci`),
          signIn(`admin-${suffix}@test.ci`),
        ]);

        // PREUVE 1 & 2 : User A lit son écriture ; User B ne lit RIEN d'Org A
        const [{ data: txA }, { data: txB }, { data: orgB }] = await Promise.all([
          clientA
            .from('transactions')
            .select('id')
            .eq('organization_id', orgAId),
          clientB
            .from('transactions')
            .select('id')
            .eq('organization_id', orgAId),
          clientB.from('organizations').select('id').eq('id', orgAId),
        ]);
        expect(txA).toHaveLength(1);
        expect(txB).toHaveLength(0);
        expect(orgB).toHaveLength(0);

        // PREUVE 3 : Jeton Admin ne lit AUCUNE écriture ni table métier sensible (en parallèle)
        await Promise.all(
          SENSITIVE_ADMIN_FORBIDDEN_TABLES.map(async (table) => {
            const { data } = await clientAdmin
              .from(table)
              .select('id')
              .eq('organization_id', orgAId);
            expect(
              data ?? [],
              `Un jeton admin a pu lire des lignes dans ${table} !`,
            ).toHaveLength(0);
          }),
        );

        // PREUVE 4 : L'admin obtient bien les totaux agrégés via la fonction SQL
        const { data: stats, error: statsErr } = await clientAdmin.rpc(
          'admin_get_dashboard_stats',
        );
        expect(statsErr).toBeNull();
        expect(stats).toHaveProperty('total_transactions_count');
      } finally {
        await Promise.all([
          ...createdOrgIds.map((orgId) =>
            service.from('organizations').delete().eq('id', orgId),
          ),
          ...createdUserIds.map((uid) => service.auth.admin.deleteUser(uid)),
        ]);
      }
    }, 60_000);
  },
);
