import { escapeHtml } from '../../shared/html';

export type UnsubscribePage =
  | { readonly kind: 'confirm'; readonly formAction: string }
  | { readonly kind: 'unsubscribed' }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'needs_link' }
  | { readonly kind: 'error' };

const homeLink = `<a class="btn btn-secondary" href="/">Go to the home page</a>`;

export function renderUnsubscribePage(page: UnsubscribePage): string {
  switch (page.kind) {
    case 'confirm':
      return layout(
        'Unsubscribe',
        'Unsubscribe from SpaceX Launch Alerts?',
        'Select Unsubscribe to stop all alert emails.',
        `<form method="post" action="${escapeHtml(page.formAction)}" class="contents">
<button type="submit" class="btn btn-primary">Unsubscribe</button>
</form>
${homeLink}`,
      );
    case 'unsubscribed':
      return layout(
        'Unsubscribed',
        "You're unsubscribed",
        "You won't get any more alert emails. To subscribe again, use the form on the home page.",
        homeLink,
      );
    case 'not_found':
      return layout(
        'Link not found',
        'Link not found',
        'No subscription matches this link. You may have unsubscribed already.',
        homeLink,
      );
    case 'needs_link':
      return layout('Unsubscribe', 'Unsubscribe', 'Open the unsubscribe link at the bottom of any alert email.', homeLink);
    case 'error':
      return layout(
        'Something went wrong',
        'Something went wrong',
        "We couldn't process your request. Try the link again in a few minutes.",
        homeLink,
      );
  }
}

/**
 * `heading` and `message` are fixed copy from this file, not request data, so they go in unescaped.
 * Pages Functions responses ignore public/_headers, so the page relies only on the built stylesheet.
 */
function layout(title: string, heading: string, message: string, actions: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#000000">
<title>${escapeHtml(title)} | SpaceX Launch Alerts</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/assets/site.css">
</head>
<body class="flex min-h-dvh flex-col">
<header class="site-header">
<div class="page">
<a class="wordmark" href="/">SpaceX Launch Alerts</a>
<nav class="nav" aria-label="Main"><a href="/launches">Launches</a></nav>
</div>
</header>
<main class="page flex-1 pt-section pb-section">
<div class="rule max-w-measure pt-8">
<h1 class="text-title">${heading}</h1>
<p class="mt-4 text-lead text-fg-muted">${message}</p>
<div class="mt-8 flex flex-wrap gap-3">
${actions}
</div>
</div>
</main>
<footer class="border-t border-line">
<div class="page py-12">
<p class="max-w-measure text-ui font-normal text-fg-subtle">SpaceX Launch Alerts is an independent project and is not affiliated with SpaceX. Launch data comes from Launch Library 2 by The Space Devs.</p>
</div>
</footer>
</body>
</html>`;
}
