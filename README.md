# SpaceX Launch Alerts

Email alerts for SpaceX launches, and a public page that lists upcoming launches.

- ***Note:** The website is being built and has not been published yet. The release date is slated for January 10*

The site and its two endpoints run on Cloudflare Pages with Pages Functions. Supabase Postgres stores the subscribers. A separate Cloudflare Worker runs once a day on a Cron Trigger and sends the emails through Resend. Launch data comes from [Launch Library 2](https://thespacedevs.com/llapi), version 2.3.0.

## How alerts work

Subscribers choose a frequency and one or more launch types: Starship, Starlink, Crewed, Artemis, Major, or All. The Worker runs at 00:30 UTC every day. Each digest lists new matching launches in a window set by the frequency:

| Frequency | At most one digest every | Digest covers |
| --- | --- | --- |
| Daily | 1 day | the next 8 days |
| Every 3 days | 3 days | the next 10 days |
| Weekly | 7 days | the next 14 days |
| Only important | 1 day | the next 8 days, only Starship, crewed and Artemis launches in the chosen types |

- Each launch goes to a subscriber once.
- The Worker sends a launch only after Launch Library confirms its day.
- When nothing new matches, no email goes out.
- When a new matching launch would lift off on or before the subscriber's next digest day, the Worker sends an early alert.
- Every email has an unsubscribe link and `List-Unsubscribe` headers, so Gmail and Apple Mail can unsubscribe in one click. Opening the link shows a confirm page, and its Unsubscribe button deletes the subscription.

The send rules are in `daily-worker/src/decide.ts`. The launch types are in `daily-worker/src/classify.ts`.

## Requirements

- Node.js 22.12 or later. CI uses Node 22, set in `.nvmrc`.
- Deploying needs a Cloudflare account, a Supabase project, and a Resend account with a verified sending domain.
- The database tests need a Postgres 16 or 17 server.

Install the dependencies:

```bash
npm ci
```

Wrangler is a dev dependency. Run it as `npx wrangler`.

## Environment variables

### Pages Functions

`functions/subscribe.ts` and `functions/unsubscribe.ts` read these.

| Name | Required | Value |
| --- | --- | --- |
| `SUPABASE_URL` | yes | `https://<project-ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | yes, secret | The Supabase secret key, `sb_secret_...`, or the legacy `service_role` key |

Without them, the pages still load, but `POST /subscribe` answers 500. The Functions log names the missing variables.

### Daily Worker

`daily-worker/src/env.ts` reads these.

| Name | Required | Value |
| --- | --- | --- |
| `SUPABASE_URL` | yes | The same value as for Pages |
| `SUPABASE_SERVICE_ROLE_KEY` | yes, secret | The same value as for Pages |
| `RESEND_API_KEY` | yes, secret | A Resend API key that can send email |
| `FROM_EMAIL` | yes | A sender on a domain verified in Resend, such as `SpaceX Launch Alerts <alerts@example.com>` |
| `BASE_URL` | yes | The public site URL, such as `https://spacex-launch-alerts.pages.dev`. Emails link to `/launches` and `/unsubscribe` on it. |
| `POSTAL_ADDRESS` | yes | The sender's postal address. Every email footer prints it, as CAN-SPAM requires. |
| `MAX_SUBREQUESTS` | no | How many subrequests one run may make. The default is 50, the Workers Free limit. The minimum is 10. |

When a required variable is missing or invalid, the run sends nothing and fails with `No alerts sent. Worker variables missing or invalid:` followed by the names. The Worker never logs the values.

### Database tests

| Name | Required | Value |
| --- | --- | --- |
| `TEST_DATABASE_URL` | for `npm run test:db` | A Postgres URL for a role that can create and drop databases |

## Run locally

### Site and Functions

```bash
npm run dev:pages
```

This builds the site assets, then runs `wrangler pages dev public` on http://localhost:8788. It serves the pages in `public/` and the Functions in `functions/`, which are `POST /subscribe` and `GET` or `POST /unsubscribe`.

To save signups, create `.dev.vars` in the repository root with the two Pages variables. Point them at a Supabase project that has the schema. Git ignores `.dev.vars`.

```ini
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<secret key>
```

The launches page calls Launch Library 2 from the browser. It refreshes every 6 minutes while the tab is visible. The free tier allows 15 calls an hour from one network.

### Change the design

The build writes styles, scripts and fonts to `public/assets/`, and that folder is committed. After you change `design/tokens.json`, `site/styles.css` or `site/*.ts`, run `npm run build` and commit the output. `npm test` fails when the committed assets differ from a fresh build. `DESIGN.md` documents the tokens and components.

### Daily Worker

```bash
npx wrangler dev --config daily-worker/wrangler.toml --test-scheduled
```

In another terminal, trigger one run:

```bash
curl "http://localhost:8787/cdn-cgi/local/scheduled?cron=30+0+*+*+*"
```

The Worker reads local variables from `daily-worker/.dev.vars`, next to its `wrangler.toml`. Git ignores that file too. With real values, a local run reads and writes the Supabase database and sends real email through Resend. Use a test project and your own address.

## Test

```bash
npm run check
```

This runs ESLint, the TypeScript compiler on `tsconfig.json` and `tsconfig.test.json`, and the Vitest suite. CI runs it in the `check` job. `npm run test:watch` reruns the tests when files change.

```bash
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npm run test:db
```

This runs the tests in `test/db/` against a real Postgres server. Each test file creates a database named `alerts_test_<random>`, loads `test/db/supabase-roles.sql` and `supabase/schema.sql` into it, and drops it at the end. `supabase-roles.sql` adds the `anon`, `authenticated` and `service_role` roles and the default grants of a new Supabase project. CI runs these tests in the `database` job on the `postgres:17` image. To start the same server with Docker:

```bash
docker run --rm -d -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:17
```

## Set up the database

`supabase/schema.sql` is for a new database. It does not migrate the old `subscribers` table from the first version of this project, which stored `launch_types` as `jsonb` and had a `last_notified_at` column. On a database that still has that table, the script stops at `relation "subscribers" already exists`. It runs in one transaction, so it changes nothing. To use it on that database, you would have to drop the old table first, which deletes every subscriber in it. No migration script exists.

On a new Supabase project:

1. Open the SQL Editor, paste all of `supabase/schema.sql`, and run it. You can also run it with psql: `psql "<connection string>" -v ON_ERROR_STOP=1 -f supabase/schema.sql`.
2. Copy the project URL and the secret key from the project settings. They are `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.

The script creates the `subscribers`, `alert_emails` and `notified_launches` tables and six functions. The Pages Functions and the Worker call those functions through the Supabase REST API. Row level security is on with no policies. The `anon` and `authenticated` roles have no grants, so the public API keys can't read or change anything. Only `service_role` can call the functions.

## Deploy

Run `npx wrangler login` once, or set `CLOUDFLARE_API_TOKEN`. Set up the database first, then deploy Pages, then the Worker, because the Worker's `BASE_URL` is the Pages URL.

### Pages site and Functions

1. Create the Pages project once:

   ```bash
   npx wrangler pages project create spacex-launch-alerts --production-branch main
   ```

2. Set both Pages variables as secrets. A deploy only picks up secrets that exist before it starts.

   ```bash
   npx wrangler pages secret put SUPABASE_URL --project-name=spacex-launch-alerts
   npx wrangler pages secret put SUPABASE_SERVICE_ROLE_KEY --project-name=spacex-launch-alerts
   ```

3. Deploy:

   ```bash
   npm run deploy:pages
   ```

   This runs `npm run build`, then `wrangler pages deploy ./public --project-name=spacex-launch-alerts`. Wrangler compiles the Functions in `functions/` and uploads them with `public/`. The root `wrangler.toml` sets the output directory and the compatibility date.

### Daily Worker

1. Fill in the `[vars]` block in `daily-worker/wrangler.toml` with `SUPABASE_URL`, `BASE_URL`, `FROM_EMAIL` and `POSTAL_ADDRESS`. Add `MAX_SUBREQUESTS` only to change the default. Keep these values in that file, because `wrangler deploy` deletes variables set in the dashboard unless the file has `keep_vars = true`.

2. Deploy:

   ```bash
   npm run deploy:worker
   ```

   This runs `wrangler deploy --config daily-worker/wrangler.toml`. It uploads the Worker as `spacex-launch-alerts-daily` and registers the `30 0 * * *` Cron Trigger.

3. Set the two secrets. Each command deploys a new version of the Worker.

   ```bash
   npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY --config daily-worker/wrangler.toml
   npx wrangler secret put RESEND_API_KEY --config daily-worker/wrangler.toml
   ```

   Until every required variable is set, each run sends nothing and logs the missing names.

To watch runs, use `npx wrangler tail --config daily-worker/wrangler.toml`. Each run logs one JSON line with `"event":"alert_run"` and its counts, such as `claimed`, `sent`, `rejected`, `unresolved` and `stoppedBecause`.

## Troubleshooting

- If `POST /subscribe` answers 500 with "We couldn't save your subscription. Try again later.", the Pages variables are missing or invalid. `npx wrangler pages deployment tail --project-name=spacex-launch-alerts` shows which ones.
- If it answers 502 with "Try again in a few minutes.", Supabase refused the call. Check the key, and check that `schema.sql` ran on that project.
- A run sends nothing to a subscriber when nothing new matches. That is expected.
- `stoppedBecause: "subrequest limit reached"` means the run used up `MAX_SUBREQUESTS`. The remaining subscribers wait for the next day's run.
- `stoppedBecause` starting with `Resend refused the API key` means Resend answered 401 or 403. Check `RESEND_API_KEY`.
- A `Resend rejected email` warning means Resend answered 400 or 422 for that email. The warning includes Resend's error name.

## Project layout

```text
public/               pages, favicon, and the built assets in public/assets/
site/                 page scripts and styles that build into public/assets/
design/tokens.json    design tokens, documented in DESIGN.md
scripts/              the site build
functions/            Pages Functions for /subscribe and /unsubscribe
shared/               code used by both the Functions and the Worker
daily-worker/         the cron Worker and its wrangler.toml
supabase/schema.sql   the schema for a new database
test/                 Vitest tests; test/db/ needs Postgres
wrangler.toml         the Pages project configuration
```

## Attribution

This is an independent project. It is not affiliated with SpaceX, The Space Devs, Launch Library, Resend, Supabase, or Cloudflare.

Launch data is from the [Launch Library 2 API](https://thespacedevs.com/llapi).
