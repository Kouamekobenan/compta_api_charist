import { SetMetadata } from '@nestjs/common';
import type { MembershipRole } from '../../domain/value-objects/enums.js';

export const ORG_ROLES_KEY = 'org_roles';

/**
 * Restreint une route aux rôles d'entreprise autorisés (owner, employee, accountant).
 * À combiner avec SupabaseJwtGuard + OrganizationRoleGuard.
 */
export const OrgRoles = (...roles: MembershipRole[]) =>
  SetMetadata(ORG_ROLES_KEY, roles);
