# SpaceX Launch Alerts

**Personalized, non-spammy email alerts for every SpaceX launch — plus a beautiful public dashboard.**

- **Note:** *The website is being built and has not been published yet. The release date is slated for January 12 to 15*

A complete website using:

- **Hosting & Functions**: Cloudflare Pages (static site + Pages Functions)
- **Database**: Supabase
- **Email**: Resend
- **Daily automation**: Separate Cloudflare Worker with native Cron Trigger (`30 0 * * *`)
---

## Features

- **Modern dark space-themed landing page** with inline SVG hero graphics and professional favicon
- **Public upcoming launches page** (`/launches`) — no login required. Search + type filters. Mobile friendly.
- **Smart subscription form**:
  - Frequency: Daily / Every 3 days / Weekly / Only important launches
  - Preferences: Starship, Starlink, Crewed, Artemis, Major, or All
- **Secure unsubscribe flow** (`/unsubscribe?token=...`) — one-click via token (primary) + email fallback form
- **Daily autonomous email worker** (most important part):
  - Fetches from Launch Library 2 API (SpaceX filter)
  - Only considers launches in the next 14 days
  - **Smart rules** per frequency + powerful override that guarantees you never miss Starship, crewed, or Artemis launches
  - Personalized HTML emails with inline styles (excellent deliverability in Gmail, Outlook, Apple Mail)
  - Always includes one-click unsubscribe + CAN-SPAM footer
- Fully responsive, fast, zero-config Tailwind via CDN

---

## Data Source

Uses **Launch Library 2** (`https://ll.thespacedevs.com/2.3.0/`) as the primary (and only) data source because the classic `api.spacexdata.com` is down/archived.

All filtering for "SpaceX" is done client-side (public page) and server-side (worker).

---

## Project Structure

```
/spacex-launch-alerts
├── public/
│   ├── index.html              # Landing + subscribe form
│   ├── launches.html           # Public dashboard
│   ├── favicon.svg             # Clean rocket/orbit SVG favicon
├── functions/
│   ├── subscribe.js            # POST /subscribe → Supabase
│   ├── unsubscribe.js          # GET/POST /unsubscribe (token + fallback)
├── daily-worker/
│   ├── src/
│   │   ├── index.js            # The smart daily cron worker
│   ├── wrangler.toml
│   ├── package.json
├── wrangler.toml               # For Pages deployment
├── package.json
├── .gitignore
├── supabase/
│   ├── schema.sql              # Exact table definition + RLS
├── README.md
```

---

## Environment Variables

### For Cloudflare Pages (Functions)

Set these in the Cloudflare dashboard → Pages → your project → Settings → Environment variables:

| Name                        | Description                                      | Example                              |
|----------------------------|--------------------------------------------------|--------------------------------------|
| `SUPABASE_URL`             | Your Supabase project URL                        | `https://xyzabc.supabase.co`         |
| `SUPABASE_SERVICE_ROLE_KEY`| Supabase service role key (server-only, secret)  | `eyJ...`                             |

### For the Daily Worker (separate)

Set via `wrangler secret put` (or dashboard → Workers → your-worker → Settings → Variables & Secrets):

| Name                        | Description                                           | Required |
|----------------------------|-------------------------------------------------------|----------|
| `SUPABASE_URL`             | Same as above                                         | Yes      |
| `SUPABASE_SERVICE_ROLE_KEY`| Same as above                                         | Yes      |
| `RESEND_API_KEY`           | Your Resend API key                                   | Yes      |
| `FROM_EMAIL`               | Verified sender address in Resend                     | Yes      |
| `BASE_URL` (optional)      | Your final Pages URL (used in emails)                 | Recommended |

---

## Deployment — Step by Step (Beginner Friendly)

### 1. Create a Supabase Project + Table

1. Go to [supabase.com](https://supabase.com) → New project.
2. Copy the **Project URL** and **Service Role Key** (Settings → API).
3. Go to the SQL Editor and run the entire contents of `supabase/schema.sql`.

   Or create the table manually with these exact columns:

   - `id` → uuid, primary key, default: `gen_random_uuid()`
   - `email` → text, **unique**, not null
   - `frequency` → text (default 'daily')
   - `launch_types` → jsonb (default `["all"]`)
   - `last_notified_at` → timestamptz (nullable)
   - `unsubscribe_token` → text, **unique**, not null
   - `created_at` → timestamptz, default now()

4. (Recommended) Turn on Row Level Security and add the "Deny all to anon" policy shown in the schema file.

### 2. Create a Resend Account + Verify Sender

1. Sign up at [resend.com](https://resend.com).
2. Go to API Keys and create a new key.
3. Add and **verify a domain** (or use the test `onboarding@resend.dev` during development).
4. The `FROM_EMAIL` you use must be from a verified domain.

### 3. Push the Code to GitHub

- Create a new repo on GitHub.
- Upload / push the entire `spacex-launch-alerts` folder (or clone and add files).
- Recommended folder name on GitHub: `spacex-launch-alerts`

### 4. Deploy the Static Site + Functions (Cloudflare Pages)

**Option A — Via Dashboard (easiest for beginners)**

1. Go to [Cloudflare Dashboard](https://dash.cloudflare.com) → Pages → Connect to Git.
2. Connect your GitHub repo.
3. **Framework preset**: None / "Static HTML".
4. **Build command**: leave empty (or `echo "no build needed"`).
5. **Build output directory**: `public`.
6. Click Save and Deploy.
7. After first deploy, go to **Settings → Environment variables** and add:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`

**Option B — Using Wrangler CLI**

```bash
npm install
wrangler pages deploy ./public --project-name=spacex-launch-alerts
```

Then add the environment variables in the dashboard.

### 5. Deploy the Daily Worker

```bash
cd daily-worker
npm install
wrangler deploy
```

During the first deploy, Wrangler will ask you to set secrets:

```bash
wrangler secret put SUPABASE_URL
wrangler secret put SUPABASE_SERVICE_ROLE_KEY
wrangler secret put RESEND_API_KEY
wrangler secret put FROM_EMAIL
# (optional)
wrangler secret put BASE_URL
```

### 6. Add the Cron Trigger

The cron is declared in `daily-worker/wrangler.toml`:

```toml
[triggers]
crons = ["30 0 * * *"]
```

Wrangler should pick it up on `wrangler deploy`.

You can also add/edit the cron manually:
1. Cloudflare dashboard → Workers & Pages → your daily worker → Triggers → Add Cron Trigger → `30 0 * * *`

### 7. Final Configuration

- In the worker's `wrangler.toml` (or dashboard), set the `BASE_URL` variable to your actual Pages URL (e.g. `https://spacex-launch-alerts.pages.dev`).
- Test the public pages at `https://YOUR-PAGES-URL.pages.dev` and `/launches`.
- Subscribe using the form on the homepage.

---

## Testing During Development

### Test the Subscribe Flow

- Open `public/index.html` locally (double-click) or serve it.
- Fill the form and submit. It will fail locally (no `/subscribe` endpoint) — that's expected.
- Deploy to Pages first, then test the live form.

### Test Unsubscribe

- After subscribing, look at your Supabase `subscribers` table.
- Copy the `unsubscribe_token` value.
- Visit: `https://YOUR-SITE.pages.dev/unsubscribe?token=YOUR_TOKEN_HERE`
- You should see a success screen and the row should disappear from the table.

### Test the Daily Worker Logic (Local + Real)

The worker can be run locally with:

```bash
cd daily-worker
wrangler dev
```

But the cron won't fire locally. To test the **smart logic**, you have two good options:

**A. Manual test script (recommended during dev)**

Temporarily add a route or use `wrangler dev` + call a test endpoint, or:

1. In `daily-worker/src/index.js`, export a small test function or use the `fetch` handler temporarily.
2. Or run the logic manually in Node by copying the key functions and feeding sample subscriber + launch data.

**B. Force-send a test subscriber (production safe)**

- In Supabase, manually insert or edit a test subscriber with `last_notified_at` set to a date several days ago.
- Set `frequency` to `weekly` or `important_only`.
- Deploy the worker.
- Trigger the worker manually from the Cloudflare dashboard (Workers → your worker → Triggers → "Run" / "Test" the cron).
- Check logs + your inbox + the `last_notified_at` column.

### Important Test Cases for Frequency Logic

1. **Daily** — Subscribe with a launch happening tomorrow → should receive next day at 00:30 if still within 7 days.
2. **Every 3 days** — Set `last_notified_at` to 3 days ago + matching launch in 4 days → should send.
3. **Weekly** — `last_notified_at` 7+ days ago + launches in next 7 days → sends.
4. **Important only** — Only Starship/Artemis/crewed in next 10 days → sends. Normal Starlink alone → does **not** send.
5. **OVERRIDE (the critical rule)** — Even if frequency=`weekly` and you were notified yesterday, a Starship launch appearing in the next 9 days forces an email with "SPECIAL ALERT" banner.

### Launch Library 2 Rate Limits / Empty Results

The worker is defensive:
- Fetches once per run.
- Gracefully handles API errors (skips the cycle).
- Individual subscriber failures do not stop the batch.

---

## Email Best Practices (Already Implemented)

- Clean responsive HTML with inline CSS
- Clear "Special Alert" banner for override cases
- Prominent one-click unsubscribe link in every email
- CAN-SPAM compliant footer
- From a verified domain in Resend
- No spammy language

---

## Local Development Tips

```bash
# Serve the static site + test pages
npx serve public

# Or use any static server you like (Vite, Live Server, etc.)
```

The `/subscribe` and `/unsubscribe` endpoints only exist after you deploy to Cloudflare Pages.

---

## Troubleshooting

- **Emails not sending**: Check worker logs (`wrangler tail`), confirm Resend API key + verified `FROM_EMAIL`.
- **"No matching launches"**: The subscriber's `launch_types` may be too narrow, or there are genuinely no SpaceX launches in the next 14 days in the API.
- **Duplicate subscriptions**: The form updates the existing row (same email).
- **Cron not firing**: Confirm the trigger exists in the worker dashboard and the schedule string is exactly `30 0 * * *`.
- **CORS / function errors**: Make sure environment variables are set on the **Pages** project (not just the worker).

---

## License & Attribution

This is an independent open-source-style project.  
Not affiliated with SpaceX, The Space Devs, Launch Library, Resend, Supabase, or Cloudflare.

Data source: [Launch Library 2 API](https://thespacedevs.com/llapi)

Enjoy the launches — and may your notifications always arrive on time for the really big ones.

---

**Ready to deploy?** Follow the numbered steps above. Everything you need is in this repository.

Questions? The code is heavily commented. Start with `daily-worker/src/index.js` for the smart logic and `functions/subscribe.js` for the form handling.
