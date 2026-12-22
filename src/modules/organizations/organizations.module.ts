import { Module } from '@nestjs/common';
import {
  AUDIT_LOG_REPOSITORY_PORT,
  type AuditLogRepositoryPort,
} from '../../application/ports/audit-and-email.ports.js';
import {
  BUSINESS_TYPES_REPOSITORY_PORT,
  type BusinessTypesRepositoryPort,
} from '../../application/ports/business-type.repository.js';
import {
  ORGANIZATION_REPOSITORY_PORT,
  type OrganizationRepositoryPort,
} from '../../application/ports/organization.repository.js';
import { ListBusinessTypesUseCase } from '../../application/use-cases/organizations/list-business-types.use-case.js';
import { OrganizationUseCases } from '../../application/use-cases/organizations/organization.use-cases.js';
import { AuthModule } from '../auth/auth.module.js';
import { BusinessTypesController } from './business-types.controller.js';
import { OrganizationsController } from './organizations.controller.js';

@Module({
  imports: [AuthModule],
  controllers: [OrganizationsController, BusinessTypesController],
  providers: [
    {
      provide: OrganizationUseCases,
      useFactory: (
        orgRepo: OrganizationRepositoryPort,
        auditRepo: AuditLogRepositoryPort,
      ) => new OrganizationUseCases(orgRepo, auditRepo),
      inject: [ORGANIZATION_REPOSITORY_PORT, AUDIT_LOG_REPOSITORY_PORT],
    },
    {
      provide: ListBusinessTypesUseCase,
      useFactory: (repo: BusinessTypesRepositoryPort) =>
        new ListBusinessTypesUseCase(repo),
      inject: [BUSINESS_TYPES_REPOSITORY_PORT],
    },
  ],
  exports: [OrganizationUseCases, ListBusinessTypesUseCase],
})
export class OrganizationsModule {}
