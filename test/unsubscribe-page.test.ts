import { describe, expect, it } from 'vitest';
import { renderUnsubscribePage } from '../functions/_lib/unsubscribe-page';

describe('renderUnsubscribePage', () => {
  it('asks for confirmation with a POST form instead of unsubscribing on load', () => {
    const html = renderUnsubscribePage({
      kind: 'confirm',
      formAction: '/unsubscribe?token=abc&x="y"',
    });
    expect(html).toContain('<form method="post" action="/unsubscribe?token=abc&amp;x=&quot;y&quot;"');
    expect(html).toContain('<button type="submit"');
  });

  it.each(['unsubscribed', 'not_found', 'needs_link', 'error'] as const)(
    'renders the %s page without a form',
    (kind) => {
      const html = renderUnsubscribePage({ kind });
      expect(html).toContain('<h1');
      expect(html).not.toContain('<form');
      expect(html).toContain('<meta name="robots" content="noindex">');
    },
  );
});
