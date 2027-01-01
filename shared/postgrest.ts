import type { Fetch } from './http';

export interface SupabaseConfig {
  readonly url: string;
  readonly serviceRoleKey: string;
  readonly fetch: Fetch;
}

export class PostgrestError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`Supabase responded ${status}`);
    this.name = 'PostgrestError';
  }
}

/**
 * Supabase reads the new `sb_secret_` keys from `apikey` only. Legacy
 * service_role JWTs also go in `Authorization`.
 */
function authHeaders(key: string): Record<string, string> {
  return key.startsWith('eyJ') ? { apikey: key, Authorization: `Bearer ${key}` } : { apikey: key };
}

/** Calls a database function through PostgREST and returns its parsed JSON result. */
export async function callRpc(
  config: SupabaseConfig,
  name: string,
  args: Readonly<Record<string, unknown>>,
): Promise<unknown> {
  const response = await config.fetch(`${config.url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { ...authHeaders(config.serviceRoleKey), 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const text = await response.text();
  if (!response.ok) throw new PostgrestError(response.status, text);
  return text === '' ? null : (JSON.parse(text) as unknown);
}
