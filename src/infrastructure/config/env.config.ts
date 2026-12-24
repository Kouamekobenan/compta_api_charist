import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  CORS_ORIGINS: z.string().default('http://localhost:3001'),
  FRONTEND_URL: z.string().url().default('http://localhost:3001'),

  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_ANON_KEY: z.string().min(1).optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),

  AUTH_SMS_OTP_ENABLED: z
    .string()
    .default('false')
    .transform((v) => v.toLowerCase() === 'true'),
  AUTH_PIN_PEPPER: z
    .string()
    .min(16)
    .default('dev-pin-pepper-change-in-production'),

  THROTTLE_TTL_MS: z.coerce.number().int().positive().default(60_000),
  THROTTLE_LIMIT: z.coerce.number().int().positive().default(100),

  PAYMENT_PROVIDER: z.enum(['simulator', 'cinetpay', 'paydunya']).default('simulator'),
  EMAIL_PROVIDER: z.enum(['simulator', 'resend', 'brevo', 'smtp']).default('simulator'),
  FNE_PROVIDER: z.enum(['simulator', 'dgi_fne']).default('simulator'),
  SCHEDULER_ENABLED: z
    .string()
    .default('true')
    .transform((v) => v.toLowerCase() !== 'false'),

  MAIL_HOST: z.string().optional(),
  MAIL_PORT: z.coerce.number().int().positive().default(587),
  MAIL_SECURE: z
    .string()
    .default('false')
    .transform((v) => v.toLowerCase() === 'true'),
  MAIL_USER: z.string().optional(),
  MAIL_PASS: z.string().optional(),
  MAIL_FROM: z.string().default('GES_COMPTA <no-reply@ges-compta.ci>'),
});

export type AppEnvConfig = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): AppEnvConfig {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    throw new Error(
      `Configuration d'environnement invalide : ${parsed.error.message}`,
    );
  }
  return parsed.data;
}
