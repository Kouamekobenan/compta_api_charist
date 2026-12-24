import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import type { AppEnvConfig } from './infrastructure/config/env.config.js';
import { setupSwagger } from './presentation/openapi/swagger.setup.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService<AppEnvConfig>);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  const configuredOrigins = (
    configService.get('CORS_ORIGINS', { infer: true }) ?? 'http://localhost:3001'
  )
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  const corsOrigins = Array.from(
    new Set([
      'http://localhost:3000',
      'http://localhost:3001',
      'https://compta-wine-three.vercel.app',
      ...configuredOrigins,
    ]),
  );

  app.enableCors({
    origin: corsOrigins,
    credentials: true,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Payment-Signature'],
  });

  app.setGlobalPrefix('api/v1');

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  setupSwagger(app);

  const port = configService.get('PORT', { infer: true }) ?? 3000;
  await app.listen(port, '0.0.0.0');
}
await bootstrap();
