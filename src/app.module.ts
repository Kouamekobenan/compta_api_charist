import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import {
  type AppEnvConfig,
  validateEnv,
} from './infrastructure/config/env.config.js';
import { BackgroundJobsService } from './infrastructure/scheduler/background-jobs.service.js';
import { AdminModule } from './modules/admin/admin.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { CatalogModule } from './modules/catalog/catalog.module.js';
import { InvoicingModule } from './modules/invoicing/invoicing.module.js';
import { LedgerModule } from './modules/ledger/ledger.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { OrganizationsModule } from './modules/organizations/organizations.module.js';
import { SubscriptionsModule } from './modules/subscriptions/subscriptions.module.js';
import { SyncModule } from './modules/sync/sync.module.js';
import { SupabaseModule } from './modules/supabase.module.js';
import { DomainExceptionFilter } from './presentation/filters/domain-exception.filter.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppEnvConfig>) => [
        {
          ttl: config.get('THROTTLE_TTL_MS', { infer: true }) ?? 60_000,
          limit: config.get('THROTTLE_LIMIT', { infer: true }) ?? 100,
        },
      ],
    }),
    SupabaseModule,
    AuthModule,
    OrganizationsModule,
    LedgerModule,
    SyncModule,
    CatalogModule,
    InvoicingModule,
    SubscriptionsModule,
    NotificationsModule,
    AdminModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    BackgroundJobsService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_FILTER, useClass: DomainExceptionFilter },
  ],
})
export class AppModule {}
