import { Module } from '@nestjs/common';
import {
  AUDIT_LOG_REPOSITORY_PORT,
  type AuditLogRepositoryPort,
  EMAIL_OUTBOX_REPOSITORY_PORT,
  type EmailOutboxRepositoryPort,
} from '../../application/ports/audit-and-email.ports.js';
import { AUTH_PORT, type AuthPort } from '../../application/ports/auth.port.js';
import {
  ORGANIZATION_REPOSITORY_PORT,
  type OrganizationRepositoryPort,
} from '../../application/ports/organization.repository.js';
import { AuthUseCases } from '../../application/use-cases/auth/auth.use-cases.js';
import { OrganizationRoleGuard } from '../../presentation/guards/organization-role.guard.js';
import { SupabaseJwtGuard } from '../../presentation/guards/supabase-jwt.guard.js';
import { AuthController } from './auth.controller.js';

@Module({
  controllers: [AuthController],
  providers: [
    SupabaseJwtGuard,
    OrganizationRoleGuard,
    {
      provide: AuthUseCases,
      useFactory: (
        authPort: AuthPort,
        auditRepo: AuditLogRepositoryPort,
        emailOutboxRepo: EmailOutboxRepositoryPort,
        orgRepo: OrganizationRepositoryPort,
      ) => new AuthUseCases(authPort, auditRepo, emailOutboxRepo, orgRepo),
      inject: [
        AUTH_PORT,
        AUDIT_LOG_REPOSITORY_PORT,
        EMAIL_OUTBOX_REPOSITORY_PORT,
        ORGANIZATION_REPOSITORY_PORT,
      ],
    },
  ],
  exports: [AuthUseCases, SupabaseJwtGuard, OrganizationRoleGuard],
})
export class AuthModule {}
