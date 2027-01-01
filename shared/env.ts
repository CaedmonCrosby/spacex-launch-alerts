import { z } from 'zod';
import { err, ok, type Result } from './result';

const withoutTrailingSlash = (url: string): string => url.replace(/\/+$/, '');

export const supabaseEnvSchema = z.object({
  SUPABASE_URL: z.url({ protocol: /^https?$/ }).transform(withoutTrailingSlash),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
});

export const siteUrlSchema = z.url({ protocol: /^https?$/ }).transform(withoutTrailingSlash);

/** Error messages name the bad variables and never include their values. */
export function parseEnv<T extends z.ZodType>(schema: T, env: unknown): Result<z.output<T>> {
  const parsed = schema.safeParse(env);
  if (parsed.success) return ok(parsed.data);
  const names = [...new Set(parsed.error.issues.map((issue) => issue.path.join('.')))];
  return err(`missing or invalid: ${names.join(', ')}`);
}
