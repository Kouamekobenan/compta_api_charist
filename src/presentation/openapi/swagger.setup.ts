import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle('API Comptable SMT — Côte d’Ivoire (XOF)')
    .setDescription(
      'API SaaS de gestion d’entreprise basée sur le Système Minimal de Trésorerie (SMT, XOF sans décimales), Clean Architecture, Supabase PostgreSQL + RLS.',
    )
    .setVersion('1.0.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Jeton JWT Supabase Auth',
      },
      'supabase-jwt',
    )
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, document, {
    swaggerOptions: { persistAuthorization: true },
  });
}
