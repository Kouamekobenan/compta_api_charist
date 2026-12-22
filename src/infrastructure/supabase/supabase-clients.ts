import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { DomainError } from '../../domain/common/domain-error.js';
import type { AppEnvConfig } from '../config/env.config.js';

/**
 * Fabrique de clients Supabase scopés au JWT de l'utilisateur courant.
 * Chaque requête métier passe par ce client afin que la RLS PostgreSQL s'applique strictement.
 */
@Injectable()
export class SupabaseUserClientFactory {
  private readonly url: string | undefined;
  private readonly anonKey: string | undefined;

  constructor(private readonly configService: ConfigService<AppEnvConfig>) {
    this.url = this.configService.get('SUPABASE_URL', { infer: true });
    this.anonKey = this.configService.get('SUPABASE_ANON_KEY', { infer: true });
  }

  private assertConfigured(): { url: string; anonKey: string } {
    if (!this.url || !this.anonKey) {
      throw new DomainError(
        'EXTERNAL_SERVICE_ERROR',
        'Variables SUPABASE_URL et SUPABASE_ANON_KEY requises dans .env.',
      );
    }
    return { url: this.url, anonKey: this.anonKey };
  }

  createAnonClient(): SupabaseClient {
    const { url, anonKey } = this.assertConfigured();
    return createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  createForUser(accessToken: string): SupabaseClient {
    const { url, anonKey } = this.assertConfigured();
    return createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
    });
  }
}

/**
 * Client utilisant la clé de service Supabase.
 * STRICTEMENT réservé aux webhooks, tâches planifiées (email_outbox, réconciliation)
 * et statistiques agrégées. Jamais utilisé pour lire des écritures métier client.
 */
@Injectable()
export class SupabaseServiceClient {
  private client: SupabaseClient | null = null;

  constructor(private readonly configService: ConfigService<AppEnvConfig>) {}

  getClient(): SupabaseClient {
    if (!this.client) {
      const url = this.configService.get('SUPABASE_URL', { infer: true });
      const serviceKey = this.configService.get('SUPABASE_SERVICE_ROLE_KEY', {
        infer: true,
      });
      if (!url || !serviceKey) {
        throw new DomainError(
          'EXTERNAL_SERVICE_ERROR',
          'Variables SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY requises.',
        );
      }
      this.client = createClient(url, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
    }
    return this.client;
  }
}
