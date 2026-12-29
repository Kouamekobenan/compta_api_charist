import { Global, Module } from '@nestjs/common';
import { ADMIN_REPOSITORY_PORT } from '../application/ports/admin.repository.js';
import {
  AUDIT_LOG_REPOSITORY_PORT,
  EMAIL_OUTBOX_REPOSITORY_PORT,
} from '../application/ports/audit-and-email.ports.js';
import { ATTACHMENTS_REPOSITORY_PORT } from '../application/ports/attachments.repository.js';
import { AUTH_PORT } from '../application/ports/auth.port.js';
import { BUSINESS_TYPES_REPOSITORY_PORT } from '../application/ports/business-type.repository.js';
import { CATALOG_REPOSITORY_PORT } from '../application/ports/catalog.repository.js';
import { INVOICING_REPOSITORY_PORT } from '../application/ports/invoicing.repository.js';
import { LEDGER_REPOSITORY_PORT } from '../application/ports/ledger.repository.js';
import { ORGANIZATION_REPOSITORY_PORT } from '../application/ports/organization.repository.js';
import { PLANNED_EXPENSE_REPOSITORY_PORT } from '../application/ports/planned-expense.repository.js';
import { SPENDING_LIMITS_REPOSITORY_PORT } from '../application/ports/spending-limits.repository.js';
import {
  EMAIL_OUTBOX_WORKER_REPOSITORY_PORT,
  SUBSCRIPTION_REPOSITORY_PORT,
} from '../application/ports/subscription.repository.js';
import { SYNC_REPOSITORY_PORT } from '../application/ports/sync.repository.js';
import { SupabaseAdminRepository } from '../infrastructure/supabase/repositories/supabase-admin.repository.js';
import { SupabaseAttachmentsRepository } from '../infrastructure/supabase/repositories/supabase-attachments.repository.js';
import {
  SupabaseAuditLogRepository,
  SupabaseEmailOutboxRepository,
} from '../infrastructure/supabase/repositories/supabase-audit-and-email.repository.js';
import { SupabaseBusinessTypesRepository } from '../infrastructure/supabase/repositories/supabase-business-types.repository.js';
import { SupabaseCatalogRepository } from '../infrastructure/supabase/repositories/supabase-catalog.repository.js';
import { SupabaseInvoicingRepository } from '../infrastructure/supabase/repositories/supabase-invoicing.repository.js';
import { SupabaseLedgerRepository } from '../infrastructure/supabase/repositories/supabase-ledger.repository.js';
import { SupabaseOrganizationRepository } from '../infrastructure/supabase/repositories/supabase-organization.repository.js';
import { SupabasePlannedExpenseRepository } from '../infrastructure/supabase/repositories/supabase-planned-expense.repository.js';
import { SupabaseSpendingLimitsRepository } from '../infrastructure/supabase/repositories/supabase-spending-limits.repository.js';
import {
  SupabaseEmailOutboxWorkerRepository,
  SupabaseSubscriptionRepository,
} from '../infrastructure/supabase/repositories/supabase-subscription.repository.js';
import { SupabaseSyncRepository } from '../infrastructure/supabase/repositories/supabase-sync.repository.js';
import { SupabaseAuthAdapter } from '../infrastructure/supabase/supabase-auth.adapter.js';
import {
  SupabaseServiceClient,
  SupabaseUserClientFactory,
} from '../infrastructure/supabase/supabase-clients.js';

@Global()
@Module({
  providers: [
    SupabaseUserClientFactory,
    SupabaseServiceClient,
    { provide: AUTH_PORT, useClass: SupabaseAuthAdapter },
    {
      provide: ORGANIZATION_REPOSITORY_PORT,
      useClass: SupabaseOrganizationRepository,
    },
    {
      provide: BUSINESS_TYPES_REPOSITORY_PORT,
      useClass: SupabaseBusinessTypesRepository,
    },
    {
      provide: ATTACHMENTS_REPOSITORY_PORT,
      useClass: SupabaseAttachmentsRepository,
    },
    {
      provide: LEDGER_REPOSITORY_PORT,
      useClass: SupabaseLedgerRepository,
    },
    {
      provide: PLANNED_EXPENSE_REPOSITORY_PORT,
      useClass: SupabasePlannedExpenseRepository,
    },
    {
      provide: SPENDING_LIMITS_REPOSITORY_PORT,
      useClass: SupabaseSpendingLimitsRepository,
    },
    {
      provide: SYNC_REPOSITORY_PORT,
      useClass: SupabaseSyncRepository,
    },
    {
      provide: CATALOG_REPOSITORY_PORT,
      useClass: SupabaseCatalogRepository,
    },
    {
      provide: INVOICING_REPOSITORY_PORT,
      useClass: SupabaseInvoicingRepository,
    },
    {
      provide: SUBSCRIPTION_REPOSITORY_PORT,
      useClass: SupabaseSubscriptionRepository,
    },
    {
      provide: EMAIL_OUTBOX_WORKER_REPOSITORY_PORT,
      useClass: SupabaseEmailOutboxWorkerRepository,
    },
    {
      provide: ADMIN_REPOSITORY_PORT,
      useClass: SupabaseAdminRepository,
    },
    {
      provide: AUDIT_LOG_REPOSITORY_PORT,
      useClass: SupabaseAuditLogRepository,
    },
    {
      provide: EMAIL_OUTBOX_REPOSITORY_PORT,
      useClass: SupabaseEmailOutboxRepository,
    },
  ],
  exports: [
    SupabaseUserClientFactory,
    SupabaseServiceClient,
    AUTH_PORT,
    ORGANIZATION_REPOSITORY_PORT,
    BUSINESS_TYPES_REPOSITORY_PORT,
    ATTACHMENTS_REPOSITORY_PORT,
    LEDGER_REPOSITORY_PORT,
    PLANNED_EXPENSE_REPOSITORY_PORT,
    SPENDING_LIMITS_REPOSITORY_PORT,
    SYNC_REPOSITORY_PORT,
    CATALOG_REPOSITORY_PORT,
    INVOICING_REPOSITORY_PORT,
    SUBSCRIPTION_REPOSITORY_PORT,
    EMAIL_OUTBOX_WORKER_REPOSITORY_PORT,
    ADMIN_REPOSITORY_PORT,
    AUDIT_LOG_REPOSITORY_PORT,
    EMAIL_OUTBOX_REPOSITORY_PORT,
  ],
})
export class SupabaseModule {}
