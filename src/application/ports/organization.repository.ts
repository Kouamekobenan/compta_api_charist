import type {
  Membership,
  Organization,
} from '../../domain/entities/core.entities.js';
import type { MembershipRole } from '../../domain/value-objects/enums.js';

export interface UserRequestContext {
  userId: string;
  accessToken: string;
  email: string | null;
  ipAddress?: string;
  userAgent?: string;
}

export interface CreateOrganizationData {
  id: string;
  membershipId: string;
  name: string;
  businessTypeId: string;
  taxRegime?: string | null;
  rccm?: string | null;
  ncc?: string | null;
}

export interface UpdateOrganizationData {
  name?: string;
  taxRegime?: string | null;
  rccm?: string | null;
  ncc?: string | null;
}

export interface AddMemberData {
  id: string;
  organizationId: string;
  userId: string;
  role: MembershipRole;
}

export interface OrganizationInvitation {
  id: string;
  organizationId: string;
  email: string;
  fullName: string | null;
  role: MembershipRole;
  status: 'pending' | 'accepted' | 'cancelled' | 'expired';
  invitedBy: string;
  expiresAt: string;
  acceptedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateInvitationData {
  id?: string;
  organizationId: string;
  email: string;
  fullName?: string | null;
  role: MembershipRole;
  tokenHash: string;
  expiresAt: string;
}

export interface OrganizationRepositoryPort {
  createWithOwner(
    ctx: UserRequestContext,
    data: CreateOrganizationData,
  ): Promise<Organization>;
  listForUser(ctx: UserRequestContext): Promise<Organization[]>;
  findById(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<Organization | null>;
  update(
    ctx: UserRequestContext,
    organizationId: string,
    data: UpdateOrganizationData,
  ): Promise<Organization>;
  listMembers(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<Membership[]>;
  findMembership(
    ctx: UserRequestContext,
    organizationId: string,
    userId: string,
  ): Promise<Membership | null>;
  findUserIdByEmail(email: string): Promise<string | null>;
  addMember(ctx: UserRequestContext, data: AddMemberData): Promise<Membership>;
  updateMemberRole(
    ctx: UserRequestContext,
    organizationId: string,
    membershipId: string,
    role: MembershipRole,
  ): Promise<Membership>;
  softDeleteMember(
    ctx: UserRequestContext,
    organizationId: string,
    membershipId: string,
  ): Promise<void>;

  // Invitations
  createInvitation(
    ctx: UserRequestContext,
    data: CreateInvitationData,
  ): Promise<OrganizationInvitation>;
  listPendingInvitations(
    ctx: UserRequestContext,
    organizationId: string,
  ): Promise<OrganizationInvitation[]>;
  cancelInvitation(
    ctx: UserRequestContext,
    organizationId: string,
    invitationId: string,
  ): Promise<void>;
  findPendingInvitationByTokenHash(
    tokenHash: string,
  ): Promise<OrganizationInvitation | null>;
  acceptInvitationAndAttachMember(params: {
    invitationId: string;
    organizationId: string;
    userId: string;
    role: MembershipRole;
  }): Promise<Membership>;
}

export const ORGANIZATION_REPOSITORY_PORT = Symbol(
  'ORGANIZATION_REPOSITORY_PORT',
);
