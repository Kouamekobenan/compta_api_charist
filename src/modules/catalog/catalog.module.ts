import { Module } from '@nestjs/common';
import {
  CATALOG_REPOSITORY_PORT,
  type CatalogRepositoryPort,
} from '../../application/ports/catalog.repository.js';
import { CatalogUseCases } from '../../application/use-cases/catalog/catalog.use-cases.js';
import { AuthModule } from '../auth/auth.module.js';
import { CatalogController } from './catalog.controller.js';

@Module({
  imports: [AuthModule],
  controllers: [CatalogController],
  providers: [
    {
      provide: CatalogUseCases,
      useFactory: (repo: CatalogRepositoryPort) => new CatalogUseCases(repo),
      inject: [CATALOG_REPOSITORY_PORT],
    },
  ],
  exports: [CatalogUseCases],
})
export class CatalogModule {}
