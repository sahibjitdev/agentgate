import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });

const EXAMPLE_ADMIN_KEY = 'change-me-local-admin-key';

const booleanFlag = z
  .enum(['true', 'false'])
  .optional()
  .transform((value) => value === 'true');

const mongoUri = z
  .string()
  .trim()
  .regex(/^mongodb(\+srv)?:\/\/\S+$/, 'must be a mongodb:// or mongodb+srv:// URI');

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    MONGO_URI: mongoUri,
    MONGO_URI_TEST: mongoUri.optional(),
    CLIENT_ORIGIN: z.string().trim().url(),
    ADMIN_API_KEY: z.string().min(16, 'must be at least 16 characters'),
    DEMO_MODE: booleanFlag,
    RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(86_400_000).default(60_000),
    DEFAULT_MAX_CALLS_PER_WINDOW: z.coerce.number().int().min(1).max(100_000).default(20),
    DEFAULT_BUDGET_LIMIT_USD: z.coerce.number().min(0).max(1_000_000).default(5),
    LOOP_REPEAT_THRESHOLD: z.coerce.number().int().min(2).max(1000).default(4),
  })
  .superRefine((value, ctx) => {
    if (value.NODE_ENV === 'production' && value.ADMIN_API_KEY === EXAMPLE_ADMIN_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['ADMIN_API_KEY'],
        message: 'must be changed from the example value in production',
      });
    }
  });

export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConfigError';
  }
}

/**
 * Validates raw environment variables. Throws ConfigError listing every invalid key.
 * @param {Record<string, string | undefined>} source
 */
export function loadEnv(source) {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new ConfigError(`Invalid environment configuration: ${details}`);
  }
  return Object.freeze(result.data);
}

export const env = loadEnv(process.env);
