import tokens from '../../design/tokens.json';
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

/** Early alerts can arrive between digests, so the cadence describes the digest, not every email. */
const FREQUENCY_PHRASES: Readonly<Record<Frequency, string>> = {
  daily: 'a digest at most once a day',
  every_3_days: 'a digest at most every 3 days, with early alerts in between',
  weekly: 'a digest at most once a week, with early alerts in between',
  important_only: 'a daily digest of important launches only',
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
              'It was added, moved earlier or had its day confirmed after your last email, so we are sending it now. Times are in UTC.',
          }
        : {
            subject: `Launch alert: ${count} SpaceX launches before your next digest`,
            heading: 'These launches lift off before your next digest',
            intro:
              'They were added, moved earlier or had their day confirmed after your last email, so we are sending them now. Times are in UTC.',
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
    `You get these emails because you subscribed at ${data.siteUrl} and asked for ${FREQUENCY_PHRASES[data.frequency]}.`,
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

const { color } = tokens;
/** Email clients ignore web fonts, so these stacks fall back to system faces. Single quotes keep them valid inside style="". */
const SANS = tokens.font.sans.replaceAll('"', "'");
const MONO = tokens.font.mono.replaceAll('"', "'");
const px = (size: number): string => `${size}px`;

function renderHtml(data: AlertEmailData, copy: HeadlineCopy): string {
  const launchRows = data.launches.map(renderLaunchRow).join('');
  const footer = footerLines(data)
    .map((line) => `<p style="margin:0 0 12px;">${escapeHtml(line)}</p>`)
    .join('');
  const address = escapeHtml(data.postalAddress).replace(/\r?\n/g, '<br>');
  const { heading, ui, small } = tokens.text;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>${escapeHtml(copy.subject)}</title>
</head>
<body style="margin:0;padding:0;background:${color.ground};color:${color.fg};font-family:${SANS};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${color.ground}" style="background:${color.ground};">
<tr><td align="center" style="padding:${px(tokens.space['8'])} ${px(tokens.space['4'])};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${color.surface}" style="max-width:600px;background:${color.surface};border:1px solid ${color.line};">
<tr><td style="padding:${px(tokens.space['8'])} ${px(tokens.space['8'])} 0;">
<p style="margin:0;font-size:${px(ui.desktop)};line-height:${px(20)};font-weight:${ui.weight};color:${color.fg};">SpaceX Launch Alerts</p>
</td></tr>
<tr><td style="padding:${px(tokens.space['6'])} ${px(tokens.space['8'])} 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td width="${tokens.border.tickWidth}" height="1" bgcolor="${color.signal}" style="width:${px(tokens.border.tickWidth)};height:1px;font-size:0;line-height:0;background:${color.signal};">&nbsp;</td>
<td height="1" bgcolor="${color['line-strong']}" style="height:1px;font-size:0;line-height:0;background:${color['line-strong']};">&nbsp;</td>
</tr></table>
</td></tr>
<tr><td style="padding:${px(tokens.space['6'])} ${px(tokens.space['8'])} 0;">
<h1 style="margin:0;font-size:${px(heading.phone)};line-height:${heading.lineHeight};font-weight:${heading.weight};letter-spacing:${heading.tracking};color:${color.fg};">${escapeHtml(copy.heading)}</h1>
<p style="margin:${px(tokens.space['2'])} 0 0;font-size:${px(ui.desktop)};line-height:${px(20)};color:${color['fg-muted']};">${escapeHtml(copy.intro)}</p>
</td></tr>
<tr><td style="padding:${px(tokens.space['6'])} ${px(tokens.space['8'])} 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border-top:1px solid ${color.line};">${launchRows}</table>
</td></tr>
<tr><td style="padding:${px(tokens.space['8'])} ${px(tokens.space['8'])} 0;">
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="${color.fg}" style="background:${color.fg};">
<a href="${escapeHtml(data.launchesUrl)}" style="display:inline-block;padding:14px ${px(tokens.space['6'])};font-size:${px(ui.desktop)};line-height:${px(20)};font-weight:${ui.weight};color:${color.ground};text-decoration:none;">See the full launch schedule</a>
</td></tr></table>
</td></tr>
<tr><td style="padding:${px(tokens.space['12'])} ${px(tokens.space['8'])} ${px(tokens.space['8'])};">
<div style="padding-top:${px(tokens.space['6'])};border-top:1px solid ${color.line};font-size:${px(small.desktop)};line-height:${px(18)};color:${color['fg-subtle']};">
${footer}
<p style="margin:0 0 12px;"><a href="${escapeHtml(data.unsubscribeUrl)}" style="color:${color.fg};text-decoration:underline;">Unsubscribe</a> from all alert emails.</p>
<p style="margin:0 0 12px;">${address}</p>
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
  const { body, ui, small } = tokens.text;
  const badge = launch.important
    ? `<span style="font-family:${MONO};font-size:${px(small.desktop)};line-height:${px(16)};letter-spacing:0.08em;color:${color.signal};">IMPORTANT</span><br>`
    : '';
  const where = [launch.rocket, launch.pad].filter(isPresent).map(escapeHtml).join(' &middot; ');
  return `<tr><td style="padding:${px(tokens.space['4'])} 0;border-bottom:1px solid ${color.line};">
${badge}<p style="margin:0;font-family:${MONO};font-size:${px(13)};line-height:${px(20)};color:${color.fg};">${escapeHtml(formatLiftoff(launch))}</p>
<p style="margin:${px(tokens.space['1'])} 0 0;font-size:${px(body.desktop)};line-height:${px(22)};font-weight:${ui.weight};color:${color.fg};">${escapeHtml(launch.name)}</p>
${where === '' ? '' : `<p style="margin:2px 0 0;font-size:${px(ui.desktop)};line-height:${px(20)};color:${color['fg-muted']};">${where}</p>`}
${launch.status === null ? '' : `<p style="margin:2px 0 0;font-size:${px(small.desktop)};line-height:${px(18)};color:${color['fg-subtle']};">Status: ${escapeHtml(launch.status)}</p>`}
</td></tr>`;
}

function isPresent<T>(value: T | null): value is T {
  return value !== null;
}
