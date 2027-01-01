import { z } from 'zod';
import { callRpc, type SupabaseConfig } from './postgrest';
import {
  launchTypesToStored,
  type EmailAddress,
  type Preferences,
  type UnsubscribeToken,
} from './preferences';

/**
 * Adds the address, or replaces the preferences of an existing one. An existing
 * subscriber keeps their unsubscribe token, so links in earlier emails still work.
 */
export async function saveSubscriber(
  config: SupabaseConfig,
  input: {
    readonly email: EmailAddress;
    readonly preferences: Preferences;
    readonly newToken: UnsubscribeToken;
  },
): Promise<void> {
  await callRpc(config, 'upsert_subscriber', {
    p_email: input.email,
    p_frequency: input.preferences.frequency,
    p_launch_types: launchTypesToStored(input.preferences.launchTypes),
    p_unsubscribe_token: input.newToken,
  });
}

/** Deletes the subscriber with this token. Returns false when none matched. */
export async function deleteSubscriber(
  config: SupabaseConfig,
  token: UnsubscribeToken,
): Promise<boolean> {
  return z.boolean().parse(await callRpc(config, 'unsubscribe', { p_token: token }));
}
