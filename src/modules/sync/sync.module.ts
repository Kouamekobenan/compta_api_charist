import { Module } from '@nestjs/common';
import {
  SYNC_REPOSITORY_PORT,
  type SyncRepositoryPort,
} from '../../application/ports/sync.repository.js';
import { SyncUseCases } from '../../application/use-cases/sync/sync.use-cases.js';
import { AuthModule } from '../auth/auth.module.js';
import { SyncController } from './sync.controller.js';

@Module({
  imports: [AuthModule],
  controllers: [SyncController],
  providers: [
    {
      provide: SyncUseCases,
      useFactory: (syncRepo: SyncRepositoryPort) => new SyncUseCases(syncRepo),
      inject: [SYNC_REPOSITORY_PORT],
    },
  ],
  exports: [SyncUseCases],
})
export class SyncModule {}
