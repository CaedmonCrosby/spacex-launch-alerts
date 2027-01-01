import { z } from 'zod';
import { parseEnv, siteUrlSchema, supabaseEnvSchema } from '../../shared/env';
import type { Result } from '../../shared/result';

/** Workers Free allows 50 external subrequests per invocation. */
export const DEFAULT_MAX_SUBREQUESTS = 50;

const workerEnvSchema = supabaseEnvSchema.extend({
  RESEND_API_KEY: z.string().min(1),
  /** A sender on a domain verified in Resend, such as `Launch Alerts <alerts@example.com>`. */
  FROM_EMAIL: z.string().trim().min(3),
  BASE_URL: siteUrlSchema,
  /** CAN-SPAM requires a valid physical postal address in every email. */
  POSTAL_ADDRESS: z.string().trim().min(1),
  MAX_SUBREQUESTS: z.coerce.number().int().min(10).default(DEFAULT_MAX_SUBREQUESTS),
});

export type WorkerEnv = z.output<typeof workerEnvSchema>;

export function parseWorkerEnv(env: unknown): Result<WorkerEnv> {
  return parseEnv(workerEnvSchema, env);
}
