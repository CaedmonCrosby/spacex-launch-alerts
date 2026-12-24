/**
 * SpaceX Launch Alerts — Daily Worker (Cloudflare Worker + Cron)
 * 
 * Runs every day at 00:30 UTC (30 0 * * *).
 * 
 * Responsibilities:
 * - Fetch upcoming launches from Launch Library 2
 * - Filter to SpaceX only
 * - For every subscriber, determine if they should receive an email today using smart frequency rules + override logic
 * - Build personalized HTML email
 * - Send via Resend
 * - Update last_notified_at
 */

import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';

// ------------------------------
// Constants & Helpers
// ------------------------------

const LAUNCH_API = 'https://ll.thespacedevs.com/2.3.0/launches/upcoming/?limit=40&format=json';

const MS_PER_DAY = 1000 * 60 * 60 * 24;

function daysSince(dateStr) {
  if (!dateStr) return Infinity;
  const then = new Date(dateStr).getTime();
  const now = Date.now();
  return (now - then) / MS_PER_DAY;
}

function isWithinDays(dateStr, days) {
  if (!dateStr) return false;
  const launchTime = new Date(dateStr).getTime();
  const cutoff = Date.now() + (days * MS_PER_DAY);
  return launchTime <= cutoff;
}

function isSpaceXLaunch(launch) {
  const provider = launch.launch_service_provider?.name || '';
  return /spacex/i.test(provider);
}

// Categorize a launch into our preference tags
function getLaunchCategories(launch) {
  const name = (launch.name || '').toLowerCase();
  const rocketName = (launch.rocket?.configuration?.name || '').toLowerCase();
  const missionName = (launch.mission?.name || '').toLowerCase();
  const combined = `${name} ${rocketName} ${missionName}`;

  const cats = new Set();

  if (combined.includes('starship')) cats.add('starship');

  if (combined.includes('starlink')) cats.add('starlink');

  if (combined.includes('crew') || 
      combined.includes('dragon') || 
      combined.includes('polaris') ||
      combined.includes('axiom') ||
      combined.includes('inspiration')) {
    cats.add('crewed');
  }

  if (combined.includes('artemis') || 
      combined.includes('orion') || 
      combined.includes('sls')) {
    cats.add('artemis');
  }

  // Major / high-profile: Falcon Heavy, national security, GPS, key science payloads, etc.
  if (combined.includes('heavy') ||
      combined.includes('falcon heavy') ||
      combined.includes('national security') ||
      combined.includes('nssl') ||
      combined.includes('gps') ||
      combined.includes('jwst') ||
      combined.includes('hubble') ||
      combined.includes('cygnus') ||
      combined.includes('cargo') && !cats.has('starlink')) {
    cats.add('major');
  }

  // If we didn't match anything specific, still allow "all"
  if (cats.size === 0) cats.add('other');

  return Array.from(cats);
}

function isHighPriorityLaunch(launch) {
  const cats = getLaunchCategories(launch);
  return cats.includes('starship') || cats.includes('crewed') || cats.includes('artemis');
}

function launchMatchesSubscriber(launch, launchTypes) {
  if (!launchTypes || launchTypes.length === 0) return false;
  if (launchTypes.includes('all')) return true;

  const cats = getLaunchCategories(launch);
  return cats.some(cat => launchTypes.includes(cat));
}

// ------------------------------
// Email Template (clean, responsive, inline styles)
// ------------------------------

function buildEmailHTML({ subscriber, matchingLaunches, isSpecialAlert, baseUrl }) {
  const firstName = subscriber.email.split('@')[0];
  const launchCount = matchingLaunches.length;

  const subjectLine = isSpecialAlert 
    ? `Special Alert: ${launchCount} important SpaceX launch${launchCount > 1 ? 'es' : ''} coming up`
    : `${launchCount} upcoming SpaceX launch${launchCount > 1 ? 'es' : ''} — your personalized alert`;

  const unsubscribeUrl = `${baseUrl}/unsubscribe?token=${encodeURIComponent(subscriber.unsubscribe_token)}`;

  const launchesHTML = matchingLaunches.map(l => {
    const net = l.net || l.window_start;
    const dateStr = net ? new Date(net).toLocaleString('en-US', {
      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC', hour12: false
    }) + ' UTC' : 'TBD';

    const rocket = l.rocket?.configuration?.name || 'Rocket TBD';
    const site = l.pad?.name || l.pad?.location?.name || 'Launch site TBD';
    const status = l.status?.name || '';

    // Simple important badge
    const highPrio = isHighPriorityLaunch(l);
    const badge = highPrio ? `<span style="background:#431407;color:#fed7aa;font-size:10px;padding:1px 7px;border-radius:9999px;margin-left:6px;">IMPORTANT</span>` : '';

    // Links
    let links = '';
    const urls = [];
    if (l.vidURLs && l.vidURLs[0]) urls.push(`<a href="${l.vidURLs[0]}" style="color:#f97316;text-decoration:none;">Watch →</a>`);
    if (l.infoURLs) {
      const wiki = l.infoURLs.find(u => /wikipedia/i.test(u));
      if (wiki) urls.push(`<a href="${wiki}" style="color:#f97316;text-decoration:none;">Wikipedia</a>`);
    }
    if (urls.length) links = `<div style="margin-top:6px;font-size:12px;">${urls.join('  •  ')}</div>`;

    return `
      <tr>
        <td style="padding:14px 0;border-bottom:1px solid #1f2937;">
          <div style="font-size:15px;font-weight:600;color:#f1f5f9;line-height:1.25;">${escapeHtml(l.name || 'TBD Mission')} ${badge}</div>
          <div style="margin-top:2px;font-size:13px;color:#94a3b8;">${escapeHtml(rocket)}</div>
          
          <div style="margin-top:8px;font-size:13px;color:#cbd5e1;">
            <strong style="color:#e2e8f0;">${dateStr}</strong> &nbsp;•&nbsp; ${escapeHtml(site)}
          </div>
          ${status ? `<div style="margin-top:3px;font-size:12px;color:#64748b;">Status: ${escapeHtml(status)}</div>` : ''}
          ${links}
        </td>
      </tr>
    `;
  }).join('');

  const specialBanner = isSpecialAlert ? `
    <div style="background:#431407;border:1px solid #9f3418;padding:12px 18px;border-radius:12px;margin-bottom:20px;">
      <div style="color:#fdba74;font-weight:600;font-size:13px;">🚨 SPECIAL ALERT</div>
      <div style="color:#fed7aa;font-size:13px;margin-top:2px;">This email contains high-priority launches (Starship, crewed, or Artemis). We sent it immediately per our override policy.</div>
    </div>
  ` : '';

  const emptyNote = matchingLaunches.length === 0 ? `
    <div style="padding:30px 20px;text-align:center;color:#64748b;font-size:14px;">
      No launches currently match your selected preferences within the next 14 days.<br>
      We'll keep monitoring and email you when something comes up.
    </div>
  ` : '';

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(subjectLine)}</title>
</head>
<body style="margin:0;padding:0;background:#0a0f1c;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" style="background:#0a0f1c;padding:30px 0;">
    <tr>
      <td align="center">
        <!-- Container -->
        <table role="presentation" width="100%" style="max-width:620px;margin:0 auto;background:#111827;border-radius:16px;border:1px solid #1f2937;">
          <tr>
            <td style="padding:32px 36px 28px;">
              
              <!-- Header -->
              <div style="display:flex;align-items:center;gap:12px;margin-bottom:20px;">
                <div style="width:32px;height:32px;">
                  <svg width="32" height="32" viewBox="0 0 36 36" xmlns="http://www.w3.org/2000/svg">
                    <circle cx="18" cy="18" r="17" fill="#0a0f1c" stroke="#334155" stroke-width="1.5"/>
                    <path d="M13 9 L18 4 L23 9 L23 14 L18 27 L13 14 Z" fill="#f97316"/>
                    <circle cx="18" cy="13" r="2" fill="#0a0f1c"/>
                    <path d="M13 20 L11 26 L13 23 Z" fill="#64748b"/>
                    <path d="M23 20 L25 26 L23 23 Z" fill="#64748b"/>
                  </svg>
                </div>
                <div style="font-size:18px;font-weight:700;color:#f8fafc;letter-spacing:-0.3px;">SpaceX Launch Alerts</div>
              </div>

              ${specialBanner}

              <div style="font-size:21px;font-weight:600;color:#f1f5f9;line-height:1.2;margin-bottom:6px;">
                ${isSpecialAlert ? 'High-priority SpaceX launches are coming up' : 'Upcoming SpaceX launches matching your preferences'}
              </div>
              <div style="color:#94a3b8;font-size:14.5px;margin-bottom:22px;">
                Hello ${escapeHtml(firstName)}, here are the launches we think you care about.
              </div>

              <!-- Launches table -->
              <table role="presentation" width="100%" style="border-collapse:collapse;">
                ${launchesHTML || emptyNote}
              </table>

              <div style="margin-top:28px;padding-top:18px;border-top:1px solid #1f2937;font-size:13px;color:#64748b;">
                Want to change how often you hear from us or which missions matter?<br>
                Just resubscribe at <a href="${baseUrl}/" style="color:#f97316;text-decoration:none;">${baseUrl}</a> with your new preferences.
              </div>

              <div style="margin-top:26px;">
                <a href="${baseUrl}/launches" 
                   style="display:inline-block;background:#f97316;color:#0a0f1c;font-weight:700;font-size:14px;padding:11px 20px;border-radius:9999px;text-decoration:none;">
                  View full launch schedule →
                </a>
              </div>

              <!-- Footer / CAN-SPAM -->
              <div style="margin-top:40px;border-top:1px solid #1f2937;padding-top:18px;font-size:11.5px;color:#475569;line-height:1.45;">
                You are receiving this email because you subscribed at ${baseUrl}.<br>
                This message was sent by an automated system. Please do not reply directly.
                <br><br>
                <strong>One-click unsubscribe:</strong> <a href="${unsubscribeUrl}" style="color:#f97316;text-decoration:underline;">Unsubscribe instantly</a><br>
                SpaceX Launch Alerts • Independent project • Not affiliated with SpaceX
              </div>

            </td>
          </tr>
        </table>
        <!-- /Container -->
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { html, subjectLine };
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ------------------------------
// Core logic
// ------------------------------

async function fetchUpcomingLaunches() {
  const res = await fetch(LAUNCH_API, {
    headers: { 'Accept': 'application/json' },
  });

  if (!res.ok) {
    throw new Error(`Launch Library error: ${res.status}`);
  }

  const json = await res.json();
  const results = json.results || [];

  // Only SpaceX + sort by net
  const spacex = results
    .filter(isSpaceXLaunch)
    .sort((a, b) => {
      const ta = new Date(a.net || a.window_start || '2099-01-01');
      const tb = new Date(b.net || b.window_start || '2099-01-01');
      return ta - tb;
    });

  return spacex;
}

export function shouldSendToSubscriber(subscriber, matchingLaunches, now = new Date()) {
  const freq = subscriber.frequency || 'daily';
  const lastNotified = subscriber.last_notified_at;

  // Find any high-priority launches (Starship / crewed / Artemis) among the matching ones in next 10 days
  const highPriorityUpcoming = matchingLaunches.filter(l => {
    const net = l.net || l.window_start;
    return isHighPriorityLaunch(l) && isWithinDays(net, 10);
  });

  // OVERRIDE RULE — send immediately for high priority launches (even if frequency wouldn't normally trigger)
  if (highPriorityUpcoming.length > 0) {
    return { shouldSend: true, isSpecial: true };
  }

  // Normal frequency rules — only consider launches in the next 14 days (as per spec)
  const relevant = matchingLaunches.filter(l => {
    const net = l.net || l.window_start;
    return isWithinDays(net, 14);
  });

  if (relevant.length === 0) {
    return { shouldSend: false, isSpecial: false };
  }

  // Check time window for "near term"
  const next7 = relevant.filter(l => {
    const net = l.net || l.window_start;
    return isWithinDays(net, 7);
  });

  const next10 = relevant.filter(l => isWithinDays(l.net || l.window_start, 10));

  switch (freq) {
    case 'daily':
      // Send if at least one matching launch in next 7 days
      return { shouldSend: next7.length > 0, isSpecial: false };

    case 'every_3_days': {
      const daysSinceLast = daysSince(lastNotified);
      const timeOk = daysSinceLast > 2.5;
      return { shouldSend: timeOk && next7.length > 0, isSpecial: false };
    }

    case 'weekly': {
      const daysSinceLast = daysSince(lastNotified);
      const timeOk = daysSinceLast > 6;
      return { shouldSend: timeOk && next7.length > 0, isSpecial: false };
    }

    case 'important_only':
      // Only send when high-priority launches are in next 10 days (note: we already handled override above)
      return { shouldSend: next10.some(l => isHighPriorityLaunch(l)), isSpecial: false };

    default:
      return { shouldSend: false, isSpecial: false };
  }
}

async function sendEmail(resend, fromEmail, toEmail, subject, html) {
  return resend.emails.send({
    from: fromEmail,
    to: toEmail,
    subject,
    html,
  });
}

// ------------------------------
// Scheduled Handler
// ------------------------------

export default {
  async scheduled(event, env, ctx) {
    const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
    const resend = new Resend(env.RESEND_API_KEY);
    const FROM_EMAIL = env.FROM_EMAIL || 'alerts@yourdomain.com';
    const BASE_URL = (env.BASE_URL || 'https://your-pages-domain.pages.dev').replace(/\/$/, '');

    console.log('[cron] Starting SpaceX Launch Alerts daily run at', new Date().toISOString());

    try {
      // 1. Fetch launches once
      let launches = [];
      try {
        launches = await fetchUpcomingLaunches();
        console.log(`[cron] Found ${launches.length} upcoming SpaceX launches`);
      } catch (e) {
        console.error('[cron] Failed to fetch launches:', e);
        // Continue — we can still process (will result in no emails this cycle)
      }

      // 2. Fetch all subscribers (in production you may want to paginate with range if > 1000)
      const { data: subscribers, error } = await supabase
        .from('subscribers')
        .select('*');

      if (error) {
        console.error('[cron] Supabase subscriber fetch error:', error);
        return;
      }

      console.log(`[cron] Processing ${subscribers?.length || 0} subscribers`);

      let sentCount = 0;
      let skippedCount = 0;
      let errorCount = 0;

      // 3. Process each subscriber
      for (const sub of (subscribers || [])) {
        try {
          // Filter launches that match this subscriber's preferences
          const matching = launches.filter(l => launchMatchesSubscriber(l, sub.launch_types || []));

          const decision = shouldSendToSubscriber(sub, matching);

          if (!decision.shouldSend) {
            skippedCount++;
            continue;
          }

          // Build email
          const { html, subjectLine } = buildEmailHTML({
            subscriber: sub,
            matchingLaunches: matching,
            isSpecialAlert: decision.isSpecial,
            baseUrl: BASE_URL,
          });

          // Send
          const sendResult = await sendEmail(resend, FROM_EMAIL, sub.email, subjectLine, html);

          if (sendResult.error) {
            console.error(`[cron] Resend error for ${sub.email}:`, sendResult.error);
            errorCount++;
            continue;
          }

          // Update last_notified_at
          const { error: updateErr } = await supabase
            .from('subscribers')
            .update({ last_notified_at: new Date().toISOString() })
            .eq('id', sub.id);

          if (updateErr) {
            console.error(`[cron] Failed to update last_notified_at for ${sub.id}:`, updateErr);
          }

          sentCount++;
          console.log(`[cron] Sent email to ${sub.email} (${decision.isSpecial ? 'SPECIAL' : sub.frequency})`);

        } catch (subErr) {
          console.error(`[cron] Error processing subscriber ${sub.email || sub.id}:`, subErr);
          errorCount++;
        }
      }

      console.log(`[cron] COMPLETE — sent: ${sentCount}, skipped: ${skippedCount}, errors: ${errorCount}`);

    } catch (fatalErr) {
      console.error('[cron] Fatal error in daily worker:', fatalErr);
      // In real prod you might want to alert yourself here
    }
  },
};
