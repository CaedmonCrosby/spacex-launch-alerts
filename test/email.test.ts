import { describe, expect, it } from 'vitest';
import { renderAlertEmail, type AlertEmailData, type EmailLaunch } from '../daily-worker/src/email';

const starship: EmailLaunch = {
  name: 'Starship Flight 12',
  rocket: 'Starship',
  pad: 'Orbital Launch Mount A',
  status: 'Go for Launch',
  net: new Date('2027-01-09T13:30:00Z'),
  netPrecision: 'time',
  important: true,
};

const starlink: EmailLaunch = {
  name: 'Starlink Group 15-21',
  rocket: 'Falcon 9 Block 5',
  pad: null,
  status: null,
  net: new Date('2027-01-10T00:00:00Z'),
  netPrecision: 'day',
  important: false,
};

function data(overrides: Partial<AlertEmailData> = {}): AlertEmailData {
  return {
    kind: 'digest',
    frequency: 'weekly',
    launches: [starship, starlink],
    siteUrl: 'https://alerts.example',
    launchesUrl: 'https://alerts.example/launches',
    unsubscribeUrl: 'https://alerts.example/unsubscribe?token=abc',
    postalAddress: '123 Test Street\nSpringfield, ST 00000',
    ...overrides,
  };
}

describe('renderAlertEmail', () => {
  it('names the launch count in a digest subject', () => {
    expect(renderAlertEmail(data()).subject).toBe('2 upcoming SpaceX launches');
    expect(renderAlertEmail(data({ launches: [starship] })).subject).toBe(
      'Upcoming SpaceX launch: Starship Flight 12',
    );
  });

  it('names the launch and day in an early alert subject', () => {
    expect(renderAlertEmail(data({ kind: 'early', launches: [starship] })).subject).toBe(
      'Launch alert: Starship Flight 12 lifts off Sat, Jan 9',
    );
  });

  it('shows the UTC time only when Launch Library knows it', () => {
    const { text } = renderAlertEmail(data());
    expect(text).toContain('Sat, Jan 9, 13:30 UTC, Orbital Launch Mount A');
    expect(text).toContain('Sun, Jan 10, time not set');
  });

  it('puts the unsubscribe link, postal address and reason in both parts', () => {
    const { html, text } = renderAlertEmail(data());
    for (const part of [html, text]) {
      expect(part).toContain('https://alerts.example/unsubscribe?token=abc');
      expect(part).toContain('123 Test Street');
      expect(part).toContain('at most once a week');
    }
    expect(html).toContain('123 Test Street<br>Springfield, ST 00000');
  });

  it('marks important launches', () => {
    const { html, text } = renderAlertEmail(data());
    expect(text).toContain('Starship Flight 12 [important]');
    expect(text).not.toContain('Starlink Group 15-21 [important]');
    expect(html.match(/IMPORTANT/g)).toHaveLength(1);
  });

  it('escapes launch data and addresses in the HTML', () => {
    const { html } = renderAlertEmail(
      data({
        launches: [{ ...starship, name: '<script>alert(1)</script>' }],
        postalAddress: 'A & B "Co"',
      }),
    );
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('A &amp; B &quot;Co&quot;');
  });
});
