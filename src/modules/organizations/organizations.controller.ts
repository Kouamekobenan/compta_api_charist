import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { UserRequestContext } from '../../application/ports/organization.repository.js';
import { OrganizationUseCases } from '../../application/use-cases/organizations/organization.use-cases.js';
import { CurrentUserContext } from '../../presentation/decorators/current-user.decorator.js';
import { OrgRoles } from '../../presentation/decorators/org-roles.decorator.js';
import { OrganizationRoleGuard } from '../../presentation/guards/organization-role.guard.js';
import { SupabaseJwtGuard } from '../../presentation/guards/supabase-jwt.guard.js';
import {
  AddMemberDto,
  CreateOrganizationDto,
  UpdateMemberRoleDto,
  UpdateOrganizationDto,
} from './organizations.dto.js';

@ApiTags('organizations')
@ApiBearerAuth('supabase-jwt')
@UseGuards(SupabaseJwtGuard, OrganizationRoleGuard)
@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly orgUseCases: OrganizationUseCases) {}

  @Post()
  @ApiOperation({ summary: 'Créer une entreprise (propriétaire = utilisateur courant)' })
  create(
    @CurrentUserContext() ctx: UserRequestContext,
    @Body() dto: CreateOrganizationDto,
  ) {
    return this.orgUseCases.createOrganization(ctx, dto);
  }

  @Get()
  @ApiOperation({ summary: 'Lister les entreprises dont je suis membre (RLS)' })
  listMine(@CurrentUserContext() ctx: UserRequestContext) {
    return this.orgUseCases.listMyOrganizations(ctx);
  }

  @Get(':orgId')
  @ApiOperation({ summary: 'Consulter une entreprise par identifiant (RLS)' })
  getOne(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
  ) {
    return this.orgUseCases.getOrganization(ctx, orgId);
  }

  @Patch(':orgId')
  @OrgRoles('owner')
  @ApiOperation({ summary: 'Mettre à jour une entreprise (propriétaire uniquement)' })
  update(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Body() dto: UpdateOrganizationDto,
  ) {
    return this.orgUseCases.updateOrganization(ctx, orgId, dto);
  }

  @Get(':orgId/members')
  @ApiOperation({ summary: 'Lister les membres de l’entreprise' })
  listMembers(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
  ) {
    return this.orgUseCases.listMembers(ctx, orgId);
  }

  @Post(':orgId/members')
  @OrgRoles('owner')
  @ApiOperation({
    summary:
      'Ajouter ou inviter un membre par e-mail (propriétaire uniquement) : associe immédiatement si le compte existe, sinon crée une invitation 7j',
  })
  addMember(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Body() dto: AddMemberDto,
  ) {
    return this.orgUseCases.addOrInviteMember(ctx, {
      id: dto.id,
      email: dto.email,
      fullName: dto.fullName,
      userId: dto.userId,
      role: dto.role,
      organizationId: orgId,
    });
  }

  @Patch(':orgId/members/:memberId')
  @OrgRoles('owner')
  @ApiOperation({ summary: 'Modifier le rôle d’un membre (propriétaire uniquement)' })
  updateMemberRole(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Param('memberId') memberId: string,
    @Body() dto: UpdateMemberRoleDto,
  ) {
    return this.orgUseCases.updateMemberRole(ctx, orgId, memberId, dto.role);
  }

  @Delete(':orgId/members/:memberId')
  @OrgRoles('owner')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Retirer un membre (propriétaire uniquement, suppression logique)' })
  removeMember(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Param('memberId') memberId: string,
  ) {
    return this.orgUseCases.removeMember(ctx, orgId, memberId);
  }

  @Get(':orgId/invitations')
  @OrgRoles('owner')
  @ApiOperation({
    summary: 'Lister les invitations en attente de l’entreprise (propriétaire uniquement)',
  })
  listInvitations(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
  ) {
    return this.orgUseCases.listPendingInvitations(ctx, orgId);
  }

  @Delete(':orgId/invitations/:invitationId')
  @OrgRoles('owner')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Annuler une invitation en attente (propriétaire uniquement)',
  })
  cancelInvitation(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Param('invitationId') invitationId: string,
  ) {
    return this.orgUseCases.cancelInvitation(ctx, orgId, invitationId);
  }
}
