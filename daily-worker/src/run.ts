import { unsubscribeUrl } from '../../shared/unsubscribe-url';
import { utcDayOf } from './days';
import { decideAlert, isImportantLaunch, lookaheadEnd } from './decide';
import { renderAlertEmail, type EmailLaunch } from './email';
import type { Launch, SkippedLaunch } from './launch-library';
import { resendRequestBody, type SendResult } from './resend';
import type { AlertEmailId, AlertStore, Subscriber, SubscriberId } from './store';

/** Resend keeps idempotency keys for 24 hours. Retrying later could send twice. */
export const RETRY_WINDOW_HOURS = 23;
export const SEND_ATTEMPTS = 3;
/** Resend's default limit is 2 requests per second per team. */
export const SEND_INTERVAL_MS = 500;
export const SUBSCRIBER_PAGE_SIZE = 500;
const MAX_RETRY_WAIT_MS = 10_000;

export interface RunConfig {
  readonly siteUrl: string;
  readonly fromEmail: string;
  readonly postalAddress: string;
}

export interface RunDeps {
  readonly store: AlertStore;
  readonly fetchLaunches: (until: Date) => Promise<{
    readonly launches: readonly Launch[];
    readonly skipped: readonly SkippedLaunch[];
  }>;
  readonly sendEmail: (idempotencyKey: AlertEmailId, body: string) => Promise<SendResult>;
  /** Subrequests left in this invocation. */
  readonly remainingSubrequests: () => number;
  readonly sleep: (ms: number) => Promise<void>;
}

export interface RunReport {
  retried: number;
  claimed: number;
  sent: number;
  rejected: number;
  /** Emails left pending because the outcome is unknown or the run stopped before sending them. */
  unresolved: number;
  /** Another run claimed first, or the subscriber left. */
  conflicts: number;
  invalidSubscribers: number;
  skippedLaunches: number;
  stoppedBecause: string | null;
}

/** Subrequests to claim, send and record one email. */
const EMAIL_COST = 3;
/** Subrequests to send and record an email that is already claimed. */
const DELIVERY_COST = 2;

class StopRun extends Error {}

export async function runAlerts(now: Date, config: RunConfig, deps: RunDeps): Promise<RunReport> {
  const report: RunReport = {
    retried: 0,
    claimed: 0,
    sent: 0,
    rejected: 0,
    unresolved: 0,
    conflicts: 0,
    invalidSubscribers: 0,
    skippedLaunches: 0,
    stoppedBecause: null,
  };
  let sendsSoFar = 0;

  async function deliver(id: AlertEmailId, body: string): Promise<void> {
    for (let attempt = 1; attempt <= SEND_ATTEMPTS; attempt++) {
      if (deps.remainingSubrequests() < DELIVERY_COST) {
        report.unresolved++;
        throw new StopRun('subrequest limit reached');
      }
      if (sendsSoFar++ > 0) await deps.sleep(SEND_INTERVAL_MS);
      const result = await deps.sendEmail(id, body);
      switch (result.kind) {
        case 'sent':
          await deps.store.finishEmail(id, { status: 'sent', resendId: result.resendId });
          report.sent++;
          return;
        case 'rejected':
          await deps.store.finishEmail(id, { status: 'rejected' });
          console.warn(`Resend rejected email ${id}: ${result.status} ${result.detail}`);
          report.rejected++;
          return;
        case 'unknown':
          console.warn(`Sending email ${id} failed: ${result.status ?? 'network'} ${result.detail}`);
          if (result.status === 401 || result.status === 403) {
            report.unresolved++;
            throw new StopRun(`Resend refused the API key (${result.status})`);
          }
          if (attempt < SEND_ATTEMPTS) {
            const waitMs =
              result.retryAfterSeconds === null
                ? 1000 * 2 ** (attempt - 1)
                : result.retryAfterSeconds * 1000;
            await deps.sleep(Math.min(waitMs, MAX_RETRY_WAIT_MS));
          }
      }
    }
    report.unresolved++;
  }

  async function alert(subscriber: Subscriber, launches: readonly Launch[]): Promise<void> {
    const decision = decideAlert({
      now,
      preferences: subscriber.preferences,
      history: subscriber.history,
      launches,
    });
    if (decision.kind === 'none') return;
    if (deps.remainingSubrequests() < EMAIL_COST) throw new StopRun('subrequest limit reached');

    const [first, ...rest] = decision.launches;
    const link = unsubscribeUrl(config.siteUrl, subscriber.unsubscribeToken);
    const email = renderAlertEmail({
      kind: decision.kind,
      frequency: subscriber.preferences.frequency,
      launches: [toEmailLaunch(first), ...rest.map(toEmailLaunch)],
      siteUrl: config.siteUrl,
      launchesUrl: `${config.siteUrl}/launches`,
      unsubscribeUrl: link,
      postalAddress: config.postalAddress,
    });
    const body = resendRequestBody({
      from: config.fromEmail,
      to: subscriber.email,
      email,
      unsubscribeUrl: link,
    });
    const id = await deps.store.claimEmail({
      subscriberId: subscriber.id,
      expectedLastDigestDay: subscriber.history.lastDigestDay,
      kind: decision.kind,
      day: utcDayOf(now),
      launchIds: [first.id, ...rest.map((launch) => launch.id)],
      requestBody: body,
    });
    if (id === null) {
      report.conflicts++;
      return;
    }
    report.claimed++;
    await deliver(id, body);
  }

  try {
    for (const pending of await deps.store.takePendingEmails(RETRY_WINDOW_HOURS)) {
      report.retried++;
      await deliver(pending.id, pending.requestBody);
    }

    const { launches, skipped } = await deps.fetchLaunches(lookaheadEnd(utcDayOf(now)));
    report.skippedLaunches = skipped.length;
    for (const launch of skipped.slice(0, 5)) {
      console.warn(`Skipped launch ${launch.id ?? 'without id'}: ${launch.reason}`);
    }
    const launchIds = launches.map((launch) => launch.id);

    let after: SubscriberId | null = null;
    for (;;) {
      const page = await deps.store.listSubscribers({ launchIds, after, limit: SUBSCRIBER_PAGE_SIZE });
      report.invalidSubscribers += page.invalid.length;
      for (const row of page.invalid) console.warn(`Subscriber ${row.id} has an invalid ${row.reason}`);
      for (const subscriber of page.subscribers) await alert(subscriber, launches);
      if (page.lastId === null || page.rowCount < SUBSCRIBER_PAGE_SIZE) break;
      after = page.lastId;
    }
  } catch (error) {
    if (!(error instanceof StopRun)) throw error;
    report.stoppedBecause = error.message;
  }
  return report;
}

function toEmailLaunch(launch: Launch): EmailLaunch {
  return {
    name: launch.name,
    rocket: launch.rocket,
    pad: launch.pad,
    status: launch.status,
    net: launch.net,
    netPrecision: launch.netPrecision === 'time' ? 'time' : 'day',
    important: isImportantLaunch(launch.categories),
  };
}
