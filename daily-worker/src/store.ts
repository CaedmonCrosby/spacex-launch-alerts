import { z } from 'zod';
import { callRpc, type SupabaseConfig } from '../../shared/postgrest';
import {
  isUnsubscribeToken,
  parseEmail,
  parsePreferences,
  type EmailAddress,
  type Preferences,
  type UnsubscribeToken,
} from '../../shared/preferences';
import { isUtcDay, type UtcDay } from './days';
import type { SubscriberHistory } from './decide';
import type { AlertKind } from './email';
import { launchIdSchema, type LaunchId } from './launch-library';

const subscriberIdSchema = z.guid().brand<'SubscriberId'>();
export type SubscriberId = z.infer<typeof subscriberIdSchema>;
const alertEmailIdSchema = z.guid().brand<'AlertEmailId'>();
export type AlertEmailId = z.infer<typeof alertEmailIdSchema>;

export interface Subscriber {
  readonly id: SubscriberId;
  readonly email: EmailAddress;
  readonly preferences: Preferences;
  readonly unsubscribeToken: UnsubscribeToken;
  readonly history: SubscriberHistory;
}

export interface SubscriberPage {
  readonly subscribers: readonly Subscriber[];
  readonly invalid: readonly { readonly id: string; readonly reason: string }[];
  /** The ID to pass as `after` for the next page, or `null` when this page was empty. */
  readonly lastId: SubscriberId | null;
  readonly rowCount: number;
}

export interface PendingEmail {
  readonly id: AlertEmailId;
  readonly requestBody: string;
}

export interface AlertClaim {
  readonly subscriberId: SubscriberId;
  /** The claim fails if another run has recorded a digest since this was read. */
  readonly expectedLastDigestDay: UtcDay | null;
  readonly kind: AlertKind;
  readonly day: UtcDay;
  readonly launchIds: readonly [LaunchId, ...LaunchId[]];
  readonly requestBody: string;
}

export type EmailOutcome =
  | { readonly status: 'sent'; readonly resendId: string | null }
  | { readonly status: 'rejected' };

export interface AlertStore {
  /**
   * Marks pending emails older than `maxAgeHours` as expired, then returns the
   * rest. Expired emails are never sent again, and their launches stay recorded.
   */
  readonly takePendingEmails: (maxAgeHours: number) => Promise<readonly PendingEmail[]>;
  /** Notified launch IDs are limited to `launchIds`, the launches this run can send. */
  readonly listSubscribers: (page: {
    readonly launchIds: readonly LaunchId[];
    readonly after: SubscriberId | null;
    readonly limit: number;
  }) => Promise<SubscriberPage>;
  /**
   * Records the email as pending and its launches as notified, in one
   * transaction. Returns null when another run got there first or the
   * subscriber is gone.
   */
  readonly claimEmail: (claim: AlertClaim) => Promise<AlertEmailId | null>;
  /** A rejected email releases its launches, so a later run can send them. */
  readonly finishEmail: (id: AlertEmailId, outcome: EmailOutcome) => Promise<void>;
}

const pendingRowsSchema = z.array(z.object({ id: alertEmailIdSchema, request_body: z.string() }));

const subscriberRowsSchema = z.array(
  z.object({
    id: subscriberIdSchema,
    email: z.unknown(),
    frequency: z.unknown(),
    launch_types: z.unknown(),
    unsubscribe_token: z.string(),
    last_digest_day: z.string().nullable(),
    notified_launch_ids: z.array(launchIdSchema),
  }),
);

export function supabaseAlertStore(config: SupabaseConfig): AlertStore {
  return {
    async takePendingEmails(maxAgeHours) {
      const rows = pendingRowsSchema.parse(
        await callRpc(config, 'take_pending_alert_emails', { p_max_age_hours: maxAgeHours }),
      );
      return rows.map((row) => ({ id: row.id, requestBody: row.request_body }));
    },

    async listSubscribers({ launchIds, after, limit }) {
      const rows = subscriberRowsSchema.parse(
        await callRpc(config, 'alert_subscribers', {
          p_launch_ids: launchIds,
          p_after: after,
          p_limit: limit,
        }),
      );
      const subscribers: Subscriber[] = [];
      const invalid: { id: string; reason: string }[] = [];
      for (const row of rows) {
        const email = parseEmail(row.email);
        const preferences = parsePreferences({
          frequency: row.frequency,
          launchTypes: row.launch_types,
        });
        const lastDigestDay = row.last_digest_day;
        const token = row.unsubscribe_token;
        if (!email.ok) invalid.push({ id: row.id, reason: 'email' });
        else if (!preferences.ok) invalid.push({ id: row.id, reason: 'preferences' });
        else if (!isUnsubscribeToken(token)) invalid.push({ id: row.id, reason: 'unsubscribe token' });
        else if (lastDigestDay !== null && !isUtcDay(lastDigestDay)) {
          invalid.push({ id: row.id, reason: 'last digest day' });
        } else {
          subscribers.push({
            id: row.id,
            email: email.value,
            preferences: preferences.value,
            unsubscribeToken: token,
            history: { lastDigestDay, notifiedLaunchIds: new Set(row.notified_launch_ids) },
          });
        }
      }
      return { subscribers, invalid, lastId: rows.at(-1)?.id ?? null, rowCount: rows.length };
    },

    async claimEmail(claim) {
      const id = await callRpc(config, 'claim_alert_email', {
        p_subscriber_id: claim.subscriberId,
        p_expected_last_digest_day: claim.expectedLastDigestDay,
        p_kind: claim.kind,
        p_utc_day: claim.day,
        p_launch_ids: claim.launchIds,
        p_request_body: claim.requestBody,
      });
      return alertEmailIdSchema.nullable().parse(id);
    },

    async finishEmail(id, outcome) {
      await callRpc(config, 'finish_alert_email', {
        p_email_id: id,
        p_status: outcome.status,
        p_resend_id: outcome.status === 'sent' ? outcome.resendId : null,
      });
    },
  };
}
