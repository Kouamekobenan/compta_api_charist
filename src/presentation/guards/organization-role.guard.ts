import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  ORGANIZATION_REPOSITORY_PORT,
  type OrganizationRepositoryPort,
} from '../../application/ports/organization.repository.js';
import { DomainError } from '../../domain/common/domain-error.js';
import type { MembershipRole } from '../../domain/value-objects/enums.js';
import { ORG_ROLES_KEY } from '../decorators/org-roles.decorator.js';
import type { AuthenticatedRequest } from './supabase-jwt.guard.js';

/**
 * Guard RBAC par entreprise : vérifie le rôle effectif de l'utilisateur dans `memberships`
 * (sous RLS via son JWT) lorsque `@OrgRoles(...)` est posé sur la route.
 */
@Injectable()
export class OrganizationRoleGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(ORGANIZATION_REPOSITORY_PORT)
    private readonly orgRepo: OrganizationRepositoryPort,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredRoles = this.reflector.getAllAndOverride<
      MembershipRole[] | undefined
    >(ORG_ROLES_KEY, [context.getHandler(), context.getClass()]);

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.userContext) {
      throw new DomainError('UNAUTHORIZED', 'Authentification requise.');
    }

    const orgIdParam = request.params?.['orgId'];
    const orgId = Array.isArray(orgIdParam) ? orgIdParam[0] : orgIdParam;
    if (!orgId) {
      throw new DomainError('VALIDATION_ERROR', 'Paramètre orgId manquant.');
    }

    const membership = await this.orgRepo.findMembership(
      request.userContext,
      orgId,
      request.userContext.userId,
    );

    if (!membership) {
      throw new DomainError(
        'FORBIDDEN',
        'Vous n’êtes pas membre de cette entreprise.',
      );
    }

    if (!requiredRoles.includes(membership.role)) {
      throw new DomainError(
        'FORBIDDEN',
        `Action réservée aux rôles : ${requiredRoles.join(', ')} (votre rôle actuel : ${membership.role}).`,
      );
    }

    return true;
  }
}
