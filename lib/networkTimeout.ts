// Bounded waits for auth network calls.
//
// The Supabase client is created without a fetch timeout, and React
// Native fetch on a slow/flaky connection (old phones especially) can
// stay pending forever. Every registration/login await therefore sat
// behind an unbounded promise: the button showed "Creating
// account..." / a spinner until the app was killed, with no error and
// no way to retry. Wrapping each step in withNetworkTimeout turns a
// hang into a plain, retryable failure.
//
// Note: timing out does not cancel the request (Supabase queries here
// carry no AbortSignal), so a timed-out sign-up may still have created
// the account server-side. Callers must word their message for that:
// sign in with the same details first, register again only if that
// fails. Login recovery (ensureOwnProfile) rebuilds a missing profile
// row from signup metadata, so a half-created account can still get in.

export class NetworkTimeoutError extends Error {
  readonly step: string;
  readonly timeoutMs: number;

  constructor(step: string, timeoutMs: number) {
    super(`${step} timed out after ${Math.round(timeoutMs / 1000)} seconds`);
    this.name = 'NetworkTimeoutError';
    this.step = step;
    this.timeoutMs = timeoutMs;
  }
}

export function isNetworkTimeoutError(error: unknown): error is NetworkTimeoutError {
  return (
    error instanceof NetworkTimeoutError ||
    (typeof error === 'object' &&
      error !== null &&
      (error as { name?: unknown }).name === 'NetworkTimeoutError')
  );
}

/** Reject with NetworkTimeoutError if `promise` has not settled in time. */
export function withNetworkTimeout<T>(
  promise: PromiseLike<T>,
  timeoutMs: number,
  step: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new NetworkTimeoutError(step, timeoutMs)), timeoutMs);
  });
  // Promise.race subscribes to the wrapped promise, so a late
  // rejection after the timeout is handled, never unhandled.
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

// Per-step budgets. Generous for slow networks on old phones, finite
// so no screen can hang forever.
export const AUTH_TIMEOUTS = {
  /** Uniqueness / registration-number lookup RPCs. */
  lookupMs: 15_000,
  /** signUp / signInWithPassword / reset-password email. */
  authMs: 30_000,
  /** One profile-row read or upsert attempt. */
  profileMs: 12_000,
  /** Fail-open guards (login block, admin-blocked): short, then proceed. */
  guardMs: 8_000,
  /** One public-key publish attempt (retried once inside privateData). */
  publishMs: 10_000,
  /** Whole private-key unlock (chunked derive + store + publish). */
  unlockMs: 60_000,
} as const;

/**
 * Let React commit and paint the loading state before heavy work.
 * Without this, a synchronous block right after setLoading(true) can
 * freeze the screen before the spinner/button text ever renders.
 */
export function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 50));
}
