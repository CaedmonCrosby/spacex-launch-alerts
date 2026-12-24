import { escapeHtml } from '../../shared/html';
import type { Frequency } from '../../shared/preferences';

export type AlertKind = 'digest' | 'early';

export interface EmailLaunch {
  readonly name: string;
  readonly rocket: string | null;
  readonly pad: string | null;
  readonly status: string | null;
  readonly net: Date;
  /** `day` when Launch Library only knows the date, so no time is shown. */
  readonly netPrecision: 'time' | 'day';
  readonly important: boolean;
}

export interface AlertEmailData {
  readonly kind: AlertKind;
  readonly frequency: Frequency;
  readonly launches: readonly [EmailLaunch, ...EmailLaunch[]];
  readonly siteUrl: string;
  readonly launchesUrl: string;
  readonly unsubscribeUrl: string;
  readonly postalAddress: string;
}

export interface RenderedEmail {
  readonly subject: string;
  readonly html: string;
  readonly text: string;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const FREQUENCY_PHRASES: Readonly<Record<Frequency, string>> = {
  daily: 'at most once a day',
  every_3_days: 'at most every 3 days',
  weekly: 'at most once a week',
  important_only: 'for important launches only',
};

export function renderAlertEmail(data: AlertEmailData): RenderedEmail {
  const copy = headlineCopy(data);
  return {
    subject: copy.subject,
    html: renderHtml(data, copy),
    text: renderText(data, copy),
  };
}

interface HeadlineCopy {
  readonly subject: string;
  readonly heading: string;
  readonly intro: string;
}

function headlineCopy(data: AlertEmailData): HeadlineCopy {
  const [first] = data.launches;
  const count = data.launches.length;
  switch (data.kind) {
    case 'digest':
      return count === 1
        ? {
            subject: `Upcoming SpaceX launch: ${first.name}`,
            heading: 'Upcoming SpaceX launch',
            intro: 'This launch matches your choices. Times are in UTC.',
          }
        : {
            subject: `${count} upcoming SpaceX launches`,
            heading: 'Upcoming SpaceX launches',
            intro: 'These launches match your choices. Times are in UTC.',
          };
    case 'early':
      return count === 1
        ? {
            subject: `Launch alert: ${first.name} lifts off ${formatDate(first.net)}`,
            heading: 'This launch lifts off before your next digest',
            intro:
              'It was added or moved earlier after your last email, so we are sending it now. Times are in UTC.',
          }
        : {
            subject: `Launch alert: ${count} SpaceX launches before your next digest`,
            heading: 'These launches lift off before your next digest',
            intro:
              'They were added or moved earlier after your last email, so we are sending them now. Times are in UTC.',
          };
  }
}

export function formatDate(date: Date): string {
  return `${WEEKDAYS[date.getUTCDay()] ?? ''}, ${MONTHS[date.getUTCMonth()] ?? ''} ${date.getUTCDate()}`;
}

export function formatLiftoff(launch: Pick<EmailLaunch, 'net' | 'netPrecision'>): string {
  const day = formatDate(launch.net);
  switch (launch.netPrecision) {
    case 'day':
      return `${day}, time not set`;
    case 'time': {
      const hours = String(launch.net.getUTCHours()).padStart(2, '0');
      const minutes = String(launch.net.getUTCMinutes()).padStart(2, '0');
      return `${day}, ${hours}:${minutes} UTC`;
    }
  }
}

function footerLines(data: AlertEmailData): readonly string[] {
  return [
    `You get these emails because you subscribed at ${data.siteUrl} and asked for email ${FREQUENCY_PHRASES[data.frequency]}.`,
    `To change how often you get email or which launches you hear about, subscribe again at ${data.siteUrl} with the same address.`,
  ];
}

const DISCLAIMER =
  'SpaceX Launch Alerts is an independent project and is not affiliated with SpaceX. Launch data comes from Launch Library 2 by The Space Devs.';

function renderText(data: AlertEmailData, copy: HeadlineCopy): string {
  const launches = data.launches.map((launch) =>
    [
      launch.important ? `${launch.name} [important]` : launch.name,
      launch.rocket,
      [formatLiftoff(launch), launch.pad].filter(isPresent).join(', '),
      launch.status === null ? null : `Status: ${launch.status}`,
    ]
      .filter(isPresent)
      .join('\n'),
  );
  return [
    copy.heading,
    copy.intro,
    ...launches,
    `Full schedule: ${data.launchesUrl}`,
    '--',
    ...footerLines(data),
    `Unsubscribe: ${data.unsubscribeUrl}`,
    data.postalAddress,
    DISCLAIMER,
  ].join('\n\n');
}

function renderHtml(data: AlertEmailData, copy: HeadlineCopy): string {
  const launchRows = data.launches.map(renderLaunchRow).join('');
  const footer = footerLines(data)
    .map((line) => `<p style="margin:0 0 10px;">${escapeHtml(line)}</p>`)
    .join('');
  const address = escapeHtml(data.postalAddress).replace(/\r?\n/g, '<br>');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(copy.subject)}</title>
</head>
<body style="margin:0;padding:0;background:#0a0f1c;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0a0f1c;padding:30px 0;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;background:#111827;border:1px solid #1f2937;border-radius:16px;">
<tr><td style="padding:32px 36px 28px;">
<p style="margin:0 0 20px;font-size:18px;font-weight:700;color:#f8fafc;">SpaceX Launch Alerts</p>
<h1 style="margin:0 0 6px;font-size:21px;font-weight:600;line-height:1.25;color:#f1f5f9;">${escapeHtml(copy.heading)}</h1>
<p style="margin:0 0 22px;font-size:14px;color:#94a3b8;">${escapeHtml(copy.intro)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">${launchRows}</table>
<p style="margin:26px 0 0;"><a href="${escapeHtml(data.launchesUrl)}" style="display:inline-block;background:#f97316;color:#0a0f1c;font-weight:700;font-size:14px;padding:11px 20px;border-radius:9999px;text-decoration:none;">See the full launch schedule</a></p>
<div style="margin-top:36px;padding-top:18px;border-top:1px solid #1f2937;font-size:12px;line-height:1.5;color:#64748b;">
${footer}
<p style="margin:0 0 10px;"><a href="${escapeHtml(data.unsubscribeUrl)}" style="color:#f97316;text-decoration:underline;">Unsubscribe</a> from all alert emails.</p>
<p style="margin:0 0 10px;">${address}</p>
<p style="margin:0;">${escapeHtml(DISCLAIMER)}</p>
</div>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

function renderLaunchRow(launch: EmailLaunch): string {
  const badge = launch.important
    ? ' <span style="background:#431407;color:#fed7aa;font-size:10px;padding:1px 7px;border-radius:9999px;">IMPORTANT</span>'
    : '';
  const when = [formatLiftoff(launch), launch.pad].filter(isPresent).map(escapeHtml).join(' &middot; ');
  return `<tr><td style="padding:14px 0;border-bottom:1px solid #1f2937;">
<div style="font-size:15px;font-weight:600;line-height:1.3;color:#f1f5f9;">${escapeHtml(launch.name)}${badge}</div>
${launch.rocket === null ? '' : `<div style="margin-top:2px;font-size:13px;color:#94a3b8;">${escapeHtml(launch.rocket)}</div>`}
<div style="margin-top:8px;font-size:13px;color:#cbd5e1;">${when}</div>
${launch.status === null ? '' : `<div style="margin-top:3px;font-size:12px;color:#64748b;">Status: ${escapeHtml(launch.status)}</div>`}
</td></tr>`;
}

function isPresent<T>(value: T | null): value is T {
  return value !== null;
}
