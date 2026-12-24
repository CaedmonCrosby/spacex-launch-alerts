import { escapeHtml } from '../../shared/html';

export type UnsubscribePage =
  | { readonly kind: 'confirm'; readonly formAction: string }
  | { readonly kind: 'unsubscribed' }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'needs_link' }
  | { readonly kind: 'error' };

const homeLink = `<div class="text-center"><a href="/" class="inline-block px-6 py-3 rounded-2xl bg-white text-[#0a0f1c] font-semibold text-sm hover:bg-amber-100">Go to the home page</a></div>`;

export function renderUnsubscribePage(page: UnsubscribePage): string {
  switch (page.kind) {
    case 'confirm':
      return layout(
        'Unsubscribe',
        `<h1 class="text-center text-3xl font-semibold tracking-tight mb-2">Unsubscribe from SpaceX Launch Alerts?</h1>
<p class="text-center text-slate-400 mb-8">Select Unsubscribe to stop all alert emails.</p>
<form method="post" action="${escapeHtml(page.formAction)}" class="text-center">
<button type="submit" class="px-6 py-3 rounded-2xl bg-red-700 hover:bg-red-600 text-sm font-semibold text-white">Unsubscribe</button>
</form>`,
      );
    case 'unsubscribed':
      return layout(
        'Unsubscribed',
        `<h1 class="text-center text-3xl font-semibold tracking-tight mb-2">You're unsubscribed</h1>
<p class="text-center text-slate-400 mb-8">You won't get any more alert emails. To subscribe again, use the form on the home page.</p>
${homeLink}`,
      );
    case 'not_found':
      return layout(
        'Link not found',
        `<h1 class="text-center text-3xl font-semibold tracking-tight mb-2">Link not found</h1>
<p class="text-center text-slate-400 mb-8">No subscription matches this link. You may have unsubscribed already.</p>
${homeLink}`,
      );
    case 'needs_link':
      return layout(
        'Unsubscribe',
        `<h1 class="text-center text-3xl font-semibold tracking-tight mb-2">Unsubscribe</h1>
<p class="text-center text-slate-400 mb-8">Open the unsubscribe link at the bottom of any alert email.</p>
${homeLink}`,
      );
    case 'error':
      return layout(
        'Something went wrong',
        `<h1 class="text-center text-3xl font-semibold tracking-tight mb-2">Something went wrong</h1>
<p class="text-center text-slate-400 mb-8">We couldn't process your request. Try the link again in a few minutes.</p>
${homeLink}`,
      );
  }
}

function layout(title: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)} | SpaceX Launch Alerts</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-[#0a0f1c] text-slate-200 min-h-screen flex items-center justify-center p-6" style="font-family: Inter, system-ui, sans-serif;">
<main class="w-full max-w-lg">
<p class="text-center font-semibold text-xl tracking-tight mb-7"><a href="/">SpaceX Launch Alerts</a></p>
${body}
</main>
</body>
</html>`;
}
