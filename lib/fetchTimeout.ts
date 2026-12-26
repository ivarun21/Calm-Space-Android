// Global request timeout for the Supabase client.
//
// React Native fetch on a slow/flaky connection can stay pending
// forever, so any screen awaiting a database/auth/function call sat
// behind a loading circle with no error and no retry. Auth steps
// already race their own budgets (lib/networkTimeout.ts); this wrapper
// bounds every other request at the transport layer instead, so no
// screen can hang indefinitely.
//
// Storage uploads/downloads are exempt: a 50 MB community video on a
// slow connection legitimately takes longer than the budget, and
// aborting it mid-way would lose the upload. Realtime uses a
// websocket, not fetch, so it is unaffected.

export const REQUEST_TIMEOUT_MS = 25_000;

/** True for Supabase Storage URLs, which must never be time-boxed. */
export function isStorageRequestUrl(url: string): boolean {
  return url.includes('/storage/v1/');
}

function requestUrl(input: unknown): string {
  if (typeof input === 'string') return input;
  if (input && typeof input === 'object') {
    const url = (input as { url?: unknown }).url;
    if (typeof url === 'string') return url;
    // URL instances stringify to their href.
    if (typeof (input as { href?: unknown }).href === 'string') {
      return (input as { href: string }).href;
    }
  }
  return '';
}

type FetchLike = (
  input: never,
  init?: { signal?: AbortSignal | null } & Record<string, unknown>,
) => Promise<unknown>;

/**
 * Wrap a fetch implementation so non-storage requests abort after
 * `timeoutMs`. A caller-supplied AbortSignal still wins: aborting it
 * aborts the request immediately, exactly as without the wrapper.
 */
export function createTimeoutFetch<F extends FetchLike>(
  baseFetch: F,
  timeoutMs: number = REQUEST_TIMEOUT_MS,
): F {
  const wrapped = (input: never, init?: Parameters<F>[1]) => {
    if (isStorageRequestUrl(requestUrl(input))) {
      return baseFetch(input, init);
    }
    if (typeof AbortController === 'undefined') {
      return baseFetch(input, init);
    }
    const controller = new AbortController();
    const callerSignal = init?.signal ?? undefined;
    const onCallerAbort = () => controller.abort();
    if (callerSignal) {
      if (callerSignal.aborted) controller.abort();
      else callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    return baseFetch(input, { ...init, signal: controller.signal }).finally(() => {
      clearTimeout(timer);
      callerSignal?.removeEventListener('abort', onCallerAbort);
    });
  };
  return wrapped as F;
}
