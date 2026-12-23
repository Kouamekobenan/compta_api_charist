import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ATTACHMENTS_REPOSITORY_PORT,
  type AttachmentsRepositoryPort,
} from '../../application/ports/attachments.repository.js';
import {
  AUDIT_LOG_REPOSITORY_PORT,
  type AuditLogRepositoryPort,
  EMAIL_OUTBOX_REPOSITORY_PORT,
  type EmailOutboxRepositoryPort,
} from '../../application/ports/audit-and-email.ports.js';
import {
  BUSINESS_TYPES_REPOSITORY_PORT,
  type BusinessTypesRepositoryPort,
} from '../../application/ports/business-type.repository.js';
import {
  ORGANIZATION_REPOSITORY_PORT,
  type OrganizationRepositoryPort,
} from '../../application/ports/organization.repository.js';
import { AttachmentsUseCases } from '../../application/use-cases/organizations/attachments.use-cases.js';
import { ListBusinessTypesUseCase } from '../../application/use-cases/organizations/list-business-types.use-case.js';
import { OrganizationUseCases } from '../../application/use-cases/organizations/organization.use-cases.js';
import type { AppEnvConfig } from '../../infrastructure/config/env.config.js';
import { OrganizationRoleGuard } from '../../presentation/guards/organization-role.guard.js';
import { AuthModule } from '../auth/auth.module.js';
import { AttachmentsController } from './attachments.controller.js';
import { BusinessTypesController } from './business-types.controller.js';
import { OrganizationsController } from './organizations.controller.js';

@Module({
  imports: [AuthModule],
  controllers: [
    OrganizationsController,
    BusinessTypesController,
    AttachmentsController,
  ],
  providers: [
    OrganizationRoleGuard,
    {
      provide: OrganizationUseCases,
      useFactory: (
        orgRepo: OrganizationRepositoryPort,
        auditRepo: AuditLogRepositoryPort,
        emailOutbox: EmailOutboxRepositoryPort,
        config: ConfigService<AppEnvConfig>,
      ) =>
        new OrganizationUseCases(
          orgRepo,
          auditRepo,
          emailOutbox,
          config.get('FRONTEND_URL', { infer: true }) ??
            'http://localhost:3001',
        ),
      inject: [
        ORGANIZATION_REPOSITORY_PORT,
        AUDIT_LOG_REPOSITORY_PORT,
        EMAIL_OUTBOX_REPOSITORY_PORT,
        ConfigService,
      ],
    },
    {
      provide: ListBusinessTypesUseCase,
      useFactory: (repo: BusinessTypesRepositoryPort) =>
        new ListBusinessTypesUseCase(repo),
      inject: [BUSINESS_TYPES_REPOSITORY_PORT],
    },
    {
      provide: AttachmentsUseCases,
      useFactory: (repo: AttachmentsRepositoryPort) =>
        new AttachmentsUseCases(repo),
      inject: [ATTACHMENTS_REPOSITORY_PORT],
    },
  ],
  exports: [
    OrganizationUseCases,
    ListBusinessTypesUseCase,
    AttachmentsUseCases,
  ],
})
export class OrganizationsModule {}
