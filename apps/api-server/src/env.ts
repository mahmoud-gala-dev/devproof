import path from 'node:path';
import { z } from 'zod';
import { defaultDatabaseUrl, repositoryRoot } from '@devproof/database';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  HOST: z.string().default('127.0.0.1'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.string().default(defaultDatabaseUrl()),
  SESSION_COOKIE_NAME: z.string().min(1).default('dp_session'),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 365).default(168),
  ARTIFACT_ROOT: z.string().default(path.join(repositoryRoot(), 'data', 'artifacts')),
  QUEUE_DRIVER: z.enum(['local', 'redis']).default('local'),
  /** Required when QUEUE_DRIVER=redis. */
  REDIS_URL: z.string().optional(),
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().default('us-east-1'),
  /** Set for MinIO or another S3-compatible server; omit for AWS S3. */
  S3_ENDPOINT: z.string().optional(),
  S3_ACCESS_KEY: z.string().optional(),
  S3_SECRET_KEY: z.string().optional(),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((value) => value === 'true'),
  RATE_LIMIT_MAX: z.coerce.number().int().min(10).max(100_000).default(600),
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().min(3).max(1000).default(10),
  PUBLIC_API_URL: z.string().url().default('http://localhost:4000'),
  /** Encrypts stored AI provider keys. Without it a key cannot be stored at all. */
  AI_ENCRYPTION_KEY: z.string().min(16).optional(),
  AI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(20000),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    throw new Error(`Invalid environment: ${issues}`);
  }
  return parsed.data;
}
