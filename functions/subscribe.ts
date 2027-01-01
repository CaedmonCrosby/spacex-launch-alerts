import { parseEnv, supabaseEnvSchema } from '../shared/env';
import { saveSubscriber } from '../shared/subscriptions';
import { handleSubscribe } from './_lib/subscribe';

export const onRequestPost: PagesFunction = async ({ request, env }) => {
  const config = parseEnv(supabaseEnvSchema, env);
  if (!config.ok) console.error(`Subscribe is not configured: ${config.error}`);
  return handleSubscribe(
    request,
    config.ok
      ? (input) =>
          saveSubscriber(
            {
              url: config.value.SUPABASE_URL,
              serviceRoleKey: config.value.SUPABASE_SERVICE_ROLE_KEY,
              fetch: (url, init) => fetch(url, init),
            },
            input,
          )
      : null,
  );
};
