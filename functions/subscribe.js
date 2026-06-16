// Cloudflare Pages Function: POST /subscribe
// Creates or updates a subscriber in Supabase.
// Expects JSON: { email, frequency, launch_types: string[] }

export async function onRequestPost(context) {
  const { request, env } = context;

  // CORS headers (useful if testing cross-origin)
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };

  if (request.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const { email, frequency, launch_types } = body;

    if (!email || typeof email !== 'string') {
      return jsonResponse({ error: 'Valid email is required.' }, 400, corsHeaders);
    }

    // Basic email validation
    const emailTrimmed = email.trim().toLowerCase();
    if (!/^[^
@s]+@[^
@s]+\.[^
@s]+$/.test(emailTrimmed)) {
      return jsonResponse({ error: 'Please enter a valid email address.' }, 400, corsHeaders);
    }

    // Normalize frequency
    const allowedFreq = ['daily', 'every_3_days', 'weekly', 'important_only'];
    const freq = allowedFreq.includes(frequency) ? frequency : 'daily';

    // Normalize launch_types (must be array)
    let types = Array.isArray(launch_types) ? launch_types : [];
    const allowedTypes = ['starship', 'starlink', 'artemis', 'crewed', 'major', 'all'];
    types = types.filter(t => allowedTypes.includes(t));

    if (types.length === 0) {
      types = ['all']; // sensible default
    }

    // Generate secure unsubscribe token (using Web Crypto)
    const token = generateSecureToken();

    // Get Supabase credentials from Pages environment variables
    const SUPABASE_URL = env.SUPABASE_URL;
    const SUPABASE_SERVICE_ROLE_KEY = env.SUPABASE_SERVICE_ROLE_KEY;

    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      console.error('Missing Supabase environment variables');
      return jsonResponse({ error: 'Server configuration error. Please contact support.' }, 500, corsHeaders);
    }

    // Check if subscriber already exists
    const existing = await fetch(
      `${SUPABASE_URL}/rest/v1/subscribers?email=eq.${encodeURIComponent(emailTrimmed)}&select=id,unsubscribe_token`,
      {
        headers: {
          'apikey': SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
        },
      }
    );

    if (!existing.ok) {
      console.error('Supabase lookup failed', await existing.text());
      return jsonResponse({ error: 'Database error. Please try again in a few moments.' }, 502, corsHeaders);
    }

    const existingData = await existing.json();

    let result;

    if (existingData.length > 0) {
      // Update existing subscriber (preserve created_at, last_notified_at)
      const id = existingData[0].id;
      const updateRes = await fetch(`${SUPABASE_URL}/rest/v1/subscribers?id=eq.${id}`, {
        method: 'PATCH',
        headers: {
          'apikey': SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
          'Prefer': 'return=minimal',
        },
        body: JSON.stringify({
          frequency: freq,
          launch_types: types,
          // Do not overwrite unsubscribe_token unless wanted — keep the existing one for security
          // If you prefer to rotate: unsubscribe_token: token,
        }),
      });

      if (!updateRes.ok) {
        console.error('Supabase update failed', await updateRes.text());
        return jsonResponse({ error: 'Could not update subscription.' }, 502, corsHeaders);
      }

      result = { updated: true };
    } else {
      // Insert new subscriber
      const insertRes = await fetch(`${SUPABASE_URL}/rest/v1/subscribers`, {
        method: 'POST',
        headers: {
          'apikey': SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
          'Prefer': 'return=minimal',
        },
        body: JSON.stringify({
          email: emailTrimmed,
          frequency: freq,
          launch_types: types,
          unsubscribe_token: token,
          // last_notified_at and created_at handled by defaults
        }),
      });

      if (!insertRes.ok) {
        const errText = await insertRes.text();
        console.error('Supabase insert failed', errText);
        // Handle unique email conflict gracefully (race condition)
        if (insertRes.status === 409 || errText.includes('duplicate')) {
          return jsonResponse({ error: 'You are already subscribed. Try unsubscribing first if you want to change settings.' }, 409, corsHeaders);
        }
        return jsonResponse({ error: 'Could not create subscription.' }, 502, corsHeaders);
      }

      result = { created: true };
    }

    // Success response — no sensitive data returned
    return jsonResponse({ 
      success: true, 
      message: 'Subscription saved. You will receive alerts based on your preferences.' 
    }, 200, corsHeaders);

  } catch (err) {
    console.error('Subscribe function error:', err);
    return jsonResponse({ error: 'Unexpected error. Please try again later.' }, 500, corsHeaders);
  }
}

function generateSecureToken() {
  // 32 bytes = 256-bit token, base64url encoded
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  
  // Convert to base64url (URL-safe)
  let str = btoa(String.fromCharCode(...bytes));
  return str.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...extraHeaders,
    },
  });
}
