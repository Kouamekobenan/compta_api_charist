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
import { SupabaseJwtGuard } from '../../presentation/guards/supabase-jwt.guard.js';
import {
  AddMemberDto,
  CreateOrganizationDto,
  UpdateMemberRoleDto,
  UpdateOrganizationDto,
} from './organizations.dto.js';

@ApiTags('organizations')
@ApiBearerAuth('supabase-jwt')
@UseGuards(SupabaseJwtGuard)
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
  @ApiOperation({ summary: 'Ajouter un membre (propriétaire uniquement)' })
  addMember(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Body() dto: AddMemberDto,
  ) {
    return this.orgUseCases.addMember(ctx, {
      id: dto.id,
      userId: dto.userId,
      role: dto.role,
      organizationId: orgId,
    });
  }

  @Patch(':orgId/members/:memberId')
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
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Retirer un membre (suppression logique)' })
  removeMember(
    @CurrentUserContext() ctx: UserRequestContext,
    @Param('orgId') orgId: string,
    @Param('memberId') memberId: string,
  ) {
    return this.orgUseCases.removeMember(ctx, orgId, memberId);
  }
}
