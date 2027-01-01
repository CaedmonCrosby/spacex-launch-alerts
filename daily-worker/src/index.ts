import type { Fetch } from '../../shared/http';
import { parseWorkerEnv } from './env';
import { fetchSpaceXLaunches } from './launch-library';
import { postToResend } from './resend';
import { runAlerts } from './run';
import { supabaseAlertStore } from './store';

export default {
  async scheduled(controller, env) {
    const config = parseWorkerEnv(env);
    if (!config.ok) throw new Error(`No alerts sent. Worker variables ${config.error}`);
    const { value } = config;

    let used = 0;
    const countedFetch: Fetch = (input, init) => {
      used++;
      return fetch(input, init);
    };

    const report = await runAlerts(
      new Date(controller.scheduledTime),
      { siteUrl: value.BASE_URL, fromEmail: value.FROM_EMAIL, postalAddress: value.POSTAL_ADDRESS },
      {
        store: supabaseAlertStore({
          url: value.SUPABASE_URL,
          serviceRoleKey: value.SUPABASE_SERVICE_ROLE_KEY,
          fetch: countedFetch,
        }),
        fetchLaunches: (until) => fetchSpaceXLaunches({ fetch: countedFetch, until }),
        sendEmail: (idempotencyKey, body) =>
          postToResend({ fetch: countedFetch, apiKey: value.RESEND_API_KEY, idempotencyKey, body }),
        remainingSubrequests: () => value.MAX_SUBREQUESTS - used,
        sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      },
    );
    console.info(JSON.stringify({ event: 'alert_run', ...report }));
  },
} satisfies ExportedHandler<Record<string, unknown>>;
