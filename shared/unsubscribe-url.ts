import type { UnsubscribeToken } from './preferences';

export function unsubscribeUrl(siteUrl: string, token: UnsubscribeToken): string {
  const url = new URL('/unsubscribe', siteUrl);
  url.searchParams.set('token', token);
  return url.toString();
}
