// Cloudflare Pages Function: GET/POST /unsubscribe
// Supports one-click via ?token=xxx (preferred)
// Also supports POST body { email } as fallback

export async function onRequest(context) {
  const { request, env } = context;

  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };

  if (request.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  const url = new URL(request.url);
  const token = url.searchParams.get('token');
  const emailParam = url.searchParams.get('email');

  const SUPABASE_URL = env.SUPABASE_URL;
  const SUPABASE_SERVICE_ROLE_KEY = env.SUPABASE_SERVICE_ROLE_KEY;

  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return htmlResponse(errorPage('Configuration error. Please contact the site administrator.'), 500);
  }

  try {
    if (request.method === 'POST') {
      // Fallback: email-based unsubscribe
      const body = await request.json().catch(() => ({}));
      const email = (body.email || emailParam || '').trim().toLowerCase();

      if (!email) {
        return htmlResponse(errorPage('Please provide a valid email or use the one-click link from your email.'), 400);
      }

      const deleted = await deleteByEmail(email, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
      if (deleted) {
        return htmlResponse(successPage('You have been unsubscribed.'));
      } else {
        return htmlResponse(errorPage('No active subscription was found for that email.'));
      }
    }

    // GET — primary path: token-based (one-click unsubscribe)
    if (token) {
      // Find by unsubscribe_token and delete
      const found = await fetch(
        `${SUPABASE_URL}/rest/v1/subscribers?unsubscribe_token=eq.${encodeURIComponent(token)}&select=id,email`,
        {
          headers: {
            'apikey': SUPABASE_SERVICE_ROLE_KEY,
            'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          },
        }
      );

      if (!found.ok) {
        return htmlResponse(errorPage('Database error while processing unsubscribe.'), 502);
      }

      const rows = await found.json();
      if (rows.length === 0) {
        return htmlResponse(errorPage('Invalid or expired unsubscribe link. You may have already unsubscribed, or the link was mistyped.'));
      }

      const subscriber = rows[0];

      // Delete the row
      const delRes = await fetch(`${SUPABASE_URL}/rest/v1/subscribers?id=eq.${subscriber.id}`, {
        method: 'DELETE',
        headers: {
          'apikey': SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          'Prefer': 'return=minimal',
        },
      });

      if (!delRes.ok) {
        console.error('Failed to delete subscriber on unsubscribe');
        return htmlResponse(errorPage('We were unable to process your unsubscribe request. Please try again later or email support.'));
      }

      return htmlResponse(successPage(`You have been successfully unsubscribed from SpaceX Launch Alerts (${escapeHtml(subscriber.email)}).`));
    }

    // If no token and GET — show a simple form fallback
    return htmlResponse(unsubscribeFormPage());

  } catch (err) {
    console.error('Unsubscribe error:', err);
    return htmlResponse(errorPage('An unexpected error occurred. Please try the link again later.'), 500);
  }
}

async function deleteByEmail(email, supabaseUrl, serviceKey) {
  const res = await fetch(
    `${supabaseUrl}/rest/v1/subscribers?email=eq.${encodeURIComponent(email)}`,
    {
      method: 'DELETE',
      headers: {
        'apikey': serviceKey,
        'Authorization': `Bearer ${serviceKey}`,
        'Prefer': 'return=minimal',
      },
    }
  );
  return res.ok;
}

function htmlResponse(html, status = 200) {
  return new Response(html, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function successPage(message) {
  return basePage(`
    <div class="max-w-md mx-auto">
      <div class="flex justify-center mb-6">
        <div class="w-14 h-14 rounded-full bg-emerald-900 flex items-center justify-center">
          <svg xmlns="http://www.w3.org/2000/svg" class="w-7 h-7 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 10l7-7m0 0l7 7m-7-7v18" />
          </svg>
        </div>
      </div>
      <h1 class="text-center text-3xl font-semibold tracking-tight mb-2">Unsubscribed</h1>
      <p class="text-center text-lg text-emerald-300 mb-8">${escapeHtml(message)}</p>
      <div class="text-center">
        <a href="/" class="inline-block px-6 py-3 rounded-2xl bg-white text-[#0a0f1c] font-semibold text-sm hover:bg-amber-100 transition-colors">Return to homepage</a>
      </div>
      <p class="text-center text-xs text-slate-500 mt-8">You can always resubscribe at any time with your preferred settings.</p>
    </div>
  `, 'Unsubscribed • SpaceX Launch Alerts');
}

function errorPage(message) {
  return basePage(`
    <div class="max-w-md mx-auto">
      <div class="flex justify-center mb-6">
        <div class="w-14 h-14 rounded-full bg-red-900/70 flex items-center justify-center">
          <svg xmlns="http://www.w3.org/2000/svg" class="w-7 h-7 text-red-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.25" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
          </svg>
        </div>
      </div>
      <h1 class="text-center text-3xl font-semibold tracking-tight mb-2">Unable to unsubscribe</h1>
      <p class="text-center text-slate-400 mb-8">${escapeHtml(message)}</p>
      
      <div class="text-center space-y-3">
        <a href="/" class="inline-block px-6 py-3 rounded-2xl bg-white text-[#0a0f1c] font-semibold text-sm hover:bg-amber-100 transition-colors">Go to homepage</a>
        <div>
          <a href="/unsubscribe" class="text-sm text-slate-400 hover:text-slate-300 underline">Try the email form instead</a>
        </div>
      </div>
    </div>
  `, 'Unsubscribe error • SpaceX Launch Alerts');
}

function unsubscribeFormPage() {
  return basePage(`
    <div class="max-w-md mx-auto">
      <h1 class="text-center font-display text-3xl font-semibold tracking-tight mb-1">Unsubscribe</h1>
      <p class="text-center text-slate-400 mb-7">Enter your email below to unsubscribe. For best security, use the one-click link from your last alert email.</p>

      <form id="unsub-form" class="space-y-4" onsubmit="submitUnsub(event)">
        <input 
          type="email" 
          id="email-input" 
          required
          placeholder="your@email.com"
          class="block w-full rounded-2xl border border-slate-700 bg-[#0a0f1c] px-5 py-3.5 text-white placeholder:text-slate-500 focus:border-orange-500 outline-none">
        
        <button type="submit" 
                class="w-full py-3 rounded-2xl bg-red-700 hover:bg-red-600 text-sm font-semibold text-white transition-colors">
          Unsubscribe me
        </button>
      </form>

      <div id="result" class="hidden mt-5 text-sm rounded-2xl px-4 py-3"></div>

      <div class="text-center mt-8">
        <a href="/" class="text-xs text-slate-500 hover:text-slate-400">← Return home</a>
      </div>
    </div>

    <script>
      async function submitUnsub(e) {
        e.preventDefault();
        const email = document.getElementById('email-input').value.trim();
        const result = document.getElementById('result');
        result.classList.remove('hidden');
        result.className = 'mt-5 text-sm rounded-2xl px-4 py-3 bg-slate-800 border border-slate-700';
        result.textContent = 'Processing...';

        try {
          const res = await fetch('/unsubscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email })
          });
          const data = await res.json().catch(() => ({}));

          if (res.ok) {
            result.className = 'mt-5 text-sm rounded-2xl px-4 py-3 bg-emerald-950 border border-emerald-900 text-emerald-300';
            result.textContent = 'You have been unsubscribed. Thank you.';
          } else {
            result.className = 'mt-5 text-sm rounded-2xl px-4 py-3 bg-red-950 border border-red-900 text-red-300';
            result.textContent = data.error || 'Could not unsubscribe.';
          }
        } catch (err) {
          result.className = 'mt-5 text-sm rounded-2xl px-4 py-3 bg-red-950 border border-red-900 text-red-300';
          result.textContent = 'Network error. Please try again.';
        }
      }
    </script>
  `, 'Unsubscribe • SpaceX Launch Alerts');
}

function basePage(innerHTML, title = 'SpaceX Launch Alerts') {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    body { font-family: Inter, system_ui, sans-serif; }
    .font-display { font-family: 'Space Grotesk', Inter, system_ui, sans-serif; letter-spacing: -0.03em; }
  </style>
</head>
<body class="bg-[#0a0f1c] text-slate-200 min-h-screen flex items-center justify-center p-6">
  <div class="w-full max-w-lg">
    <div class="flex justify-center mb-7">
      <a href="/" class="flex items-center gap-2.5 opacity-90 hover:opacity-100">
        <div class="w-9 h-9">
          <svg viewBox="0 0 36 36">
            <circle cx="18" cy="18" r="17" fill="#0a0f1c" stroke="#334155" stroke-width="1.5"/>
            <path d="M13 9 L18 4 L23 9 L23 14 L18 27 L13 14 Z" fill="#f97316"/>
            <circle cx="18" cy="13" r="2" fill="#0a0f1c"/>
            <path d="M13 20 L11 26 L13 23 Z" fill="#64748b"/>
            <path d="M23 20 L25 26 L23 23 Z" fill="#64748b"/>
          </svg>
        </div>
        <span class="font-display font-semibold text-xl tracking-tight">SpaceX Launch Alerts</span>
      </a>
    </div>
    ${innerHTML}
  </div>
</body>
</html>`;
}
