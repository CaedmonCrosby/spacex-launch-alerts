import { isUnsubscribeToken, type UnsubscribeToken } from '../../shared/preferences';
import { renderUnsubscribePage, type UnsubscribePage } from './unsubscribe-page';

export type DeleteSubscriber = (token: UnsubscribeToken) => Promise<boolean>;

const PAGE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  // The URL carries the token; keep it out of Referer headers sent to other sites.
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex',
  'X-Content-Type-Options': 'nosniff',
};

/**
 * GET shows a confirm page and changes nothing, so link scanners that open the
 * URL can't unsubscribe anyone. POST deletes the subscription. The confirm
 * button and the RFC 8058 one-click request from mail apps both POST to the
 * same URL. `deleteSubscriber` is null when the database is not configured.
 */
export async function handleUnsubscribe(
  request: Request,
  deleteSubscriber: DeleteSubscriber | null,
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD' && request.method !== 'POST') {
    return new Response('Method not allowed', {
      status: 405,
      headers: { Allow: 'GET, HEAD, POST', 'Cache-Control': 'no-store' },
    });
  }

  const token = new URL(request.url).searchParams.get('token');
  if (token === null) return page({ kind: 'needs_link' }, 200);
  if (!isUnsubscribeToken(token)) return page({ kind: 'needs_link' }, 400);
  if (request.method !== 'POST') {
    return page({ kind: 'confirm', formAction: `/unsubscribe?token=${token}` }, 200);
  }

  if (deleteSubscriber === null) return page({ kind: 'error' }, 500);
  try {
    return (await deleteSubscriber(token))
      ? page({ kind: 'unsubscribed' }, 200)
      : page({ kind: 'not_found' }, 404);
  } catch (error) {
    console.error('Unsubscribe failed', error);
    return page({ kind: 'error' }, 502);
  }
}

function page(content: UnsubscribePage, status: number): Response {
  return new Response(renderUnsubscribePage(content), { status, headers: PAGE_HEADERS });
}
