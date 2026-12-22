import { Module } from '@nestjs/common';
import {
  ADMIN_REPOSITORY_PORT,
  type AdminRepositoryPort,
} from '../../application/ports/admin.repository.js';
import {
  AUDIT_LOG_REPOSITORY_PORT,
  type AuditLogRepositoryPort,
  EMAIL_OUTBOX_REPOSITORY_PORT,
  type EmailOutboxRepositoryPort,
} from '../../application/ports/audit-and-email.ports.js';
import { AdminUseCases } from '../../application/use-cases/admin/admin.use-cases.js';
import { PlatformAdminMfaGuard } from '../../presentation/guards/platform-admin-mfa.guard.js';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AdminController } from './admin.controller.js';

@Module({
  imports: [AuthModule, NotificationsModule],
  controllers: [AdminController],
  providers: [
    PlatformAdminMfaGuard,
    {
      provide: AdminUseCases,
      useFactory: (
        adminRepo: AdminRepositoryPort,
        emailOutbox: EmailOutboxRepositoryPort,
        auditRepo: AuditLogRepositoryPort,
      ) => new AdminUseCases(adminRepo, emailOutbox, auditRepo),
      inject: [
        ADMIN_REPOSITORY_PORT,
        EMAIL_OUTBOX_REPOSITORY_PORT,
        AUDIT_LOG_REPOSITORY_PORT,
      ],
    },
  ],
})
export class AdminModule {}
