import { parseEnv, supabaseEnvSchema } from '../shared/env';
import { deleteSubscriber } from '../shared/subscriptions';
import { handleUnsubscribe } from './_lib/unsubscribe';

export const onRequest: PagesFunction = async ({ request, env }) => {
  const config = parseEnv(supabaseEnvSchema, env);
  if (!config.ok) console.error(`Unsubscribe is not configured: ${config.error}`);
  return handleUnsubscribe(
    request,
    config.ok
      ? (token) =>
          deleteSubscriber(
            {
              url: config.value.SUPABASE_URL,
              serviceRoleKey: config.value.SUPABASE_SERVICE_ROLE_KEY,
              fetch: (input, init) => fetch(input, init),
            },
            token,
          )
      : null,
  );
};
