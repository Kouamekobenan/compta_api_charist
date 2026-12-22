import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { DomainError } from '../../domain/common/domain-error.js';
import { SupabaseUserClientFactory } from '../../infrastructure/supabase/supabase-clients.js';
import type { AuthenticatedRequest } from './supabase-jwt.guard.js';

/**
 * Guard dédié à l'espace administrateur de la plateforme.
 * Exige :
 * 1) Présence active dans `platform_admins` (vérifiée avec le contexte utilisateur RLS)
 * 2) Double authentification TOTP validée (`aal === 'aal2'`)
 */
@Injectable()
export class PlatformAdminMfaGuard implements CanActivate {
  constructor(private readonly clientFactory: SupabaseUserClientFactory) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.user || !request.accessToken) {
      throw new DomainError('UNAUTHORIZED', 'Authentification requise.');
    }

    const client = this.clientFactory.createForUser(request.accessToken);
    const { data, error } = await client
      .from('platform_admins')
      .select('user_id, is_active')
      .eq('user_id', request.user.id)
      .eq('is_active', true)
      .maybeSingle();

    if (error || !data) {
      throw new DomainError(
        'FORBIDDEN',
        'Accès réservé aux administrateurs de la plateforme.',
      );
    }

    if (request.user.aal !== 'aal2') {
      throw new DomainError(
        'MFA_REQUIRED',
        'Double authentification (2FA TOTP) obligatoire pour les administrateurs.',
      );
    }

    return true;
  }
}
