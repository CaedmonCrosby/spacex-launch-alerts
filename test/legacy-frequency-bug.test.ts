import { describe, expect, it, vi } from 'vitest';

vi.mock('@supabase/supabase-js', () => ({ createClient: vi.fn() }));
vi.mock('resend', () => ({ Resend: vi.fn() }));

// @ts-expect-error legacy JS module has no types
const { shouldSendToSubscriber } = (await import('../daily-worker/src/index.js')) as {
  shouldSendToSubscriber: (
    subscriber: { frequency: string; last_notified_at: string | null },
    matchingLaunches: readonly object[],
  ) => { shouldSend: boolean };
};

describe('legacy shouldSendToSubscriber', () => {
  it('does not email a weekly subscriber the day after their last email', () => {
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const inFiveDays = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
    const starship = {
      name: 'Starship | Flight 12',
      net: inFiveDays,
      rocket: { configuration: { name: 'Starship' } },
    };

    const decision = shouldSendToSubscriber(
      { frequency: 'weekly', last_notified_at: yesterday },
      [starship],
    );

    expect(decision.shouldSend).toBe(false);
  });
});
