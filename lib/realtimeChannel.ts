// Realtime subscribe with catch-up: on (re)connect, reload once so any
// message inserted while the socket was down appears immediately.
export type RealtimeStatus = 'SUBSCRIBED' | 'CHANNEL_ERROR' | 'TIMED_OUT' | 'CLOSED' | string;

export function shouldCatchUp(status: RealtimeStatus): boolean {
  return status === 'SUBSCRIBED';
}
export function shouldRetry(status: RealtimeStatus): boolean {
  // CLOSED bhi retry hai: socket band hone par channel khud
  // dobara nahi judta, aur pehle CLOSED par kuch hota hi nahi
  // tha — screen poll ke bharose reh jaati thi. Apni marzi se
  // band kiya gaya channel (cleanup) subscribeWithResubscribe
  // ke stopped flag se rukta hai, isliye woh dobara nahi khulta.
  return status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED';
}

/** Resubscribe ka backoff: 1s, 2s, 4s … zyada se zyada 30s. */
export function reconnectDelayMs(attempt: number): number {
  const safeAttempt = Number.isFinite(attempt) && attempt > 0 ? Math.floor(attempt) : 0;
  return Math.min(1000 * 2 ** safeAttempt, 30_000);
}

export interface ResubscribableChannel {
  subscribe(callback: (status: string) => void): unknown;
}

/**
 * Channel subscribe karo; CLOSED/CHANNEL_ERROR/TIMED_OUT aaye to
 * purana channel hata kar backoff ke baad naya channel bana kar
 * khud resubscribe karo, jab tak cleanup na ho.
 *
 * - createChannel har baar naya channel (uniqueChannelName ke
 *   saath) banata hai, isliye bindings duplicate nahi hoti aur
 *   purana channel pehle remove hota hai — ek samay par ek hi
 *   live channel.
 * - Ek hi retry timer rehta hai: failure status do baar aaye to
 *   bhi do channel nahi bante.
 * - Cleanup ke baad koi resubscribe nahi, chahe removeChannel
 *   se CLOSED status baad mein aaye.
 * - SUBSCRIBED aate hi backoff reset; onStatus har status par
 *   chalta hai taaki screen ka catch-up reload pehle jaisa rahe.
 *   Poll backup screen ke paas pehle jaisa hi rehta hai.
 */
export function subscribeWithResubscribe<T extends ResubscribableChannel>(
  createChannel: () => T,
  removeChannel: (channel: T) => unknown,
  onStatus?: (status: string) => void,
): () => void {
  let stopped = false;
  let attempt = 0;
  let generation = 0;
  let current: T | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const removeQuietly = (channel: T) => {
    try {
      const result = removeChannel(channel) as
        | Promise<unknown>
        | undefined;
      if (result && typeof result.catch === 'function') {
        void result.catch(() => {});
      }
    } catch {
      // Hataana fail ho to bhi naya channel banana hai; purana
      // unique naam wala tha, kisi aur se takrayega nahi.
    }
  };

  const scheduleRetry = (gen: number) => {
    if (stopped || gen !== generation || timer !== null) return;
    const delay = reconnectDelayMs(attempt);
    attempt += 1;
    timer = setTimeout(() => {
      timer = null;
      if (stopped || gen !== generation) return;
      const old = current;
      current = null;
      // Purane channel ke baad wale status (remove se aaya
      // CLOSED) ab ignore honge.
      generation += 1;
      if (old) removeQuietly(old);
      start();
    }, delay);
  };

  const start = () => {
    if (stopped) return;
    const gen = ++generation;
    let channel: T;
    try {
      channel = createChannel();
    } catch {
      scheduleRetry(gen);
      return;
    }
    current = channel;
    try {
      channel.subscribe((status) => {
        if (stopped || gen !== generation) return;
        onStatus?.(status);
        if (status === 'SUBSCRIBED') {
          attempt = 0;
          return;
        }
        if (shouldRetry(status)) scheduleRetry(gen);
      });
    } catch {
      scheduleRetry(gen);
    }
  };

  start();

  return () => {
    if (stopped) return;
    stopped = true;
    generation += 1;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    const old = current;
    current = null;
    if (old) removeQuietly(old);
  };
}

let channelSeq = 0;

/**
 * A channel name unique to this mount. supabase.channel(name) returns
 * the EXISTING channel when the name is already in use, so two mounts
 * of one screen (tab + stack copy, a fast remount, an effect re-run
 * while removeChannel is still awaiting unsubscribe) silently share
 * one channel: bindings pile up on it (every event then reloads the
 * screen several times over), a binding added after join never joins
 * the payload (realtime looks dead), and one mount's cleanup tears
 * the channel down under the other. A per-mount suffix keeps every
 * subscription independent; the base still names the screen/account.
 */
export function uniqueChannelName(base: string): string {
  channelSeq += 1;
  return `${base}:${channelSeq}:${Math.random().toString(36).slice(2, 8)}`;
}
