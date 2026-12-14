// Realtime subscribe with catch-up: on (re)connect, reload once so any
// message inserted while the socket was down appears immediately.
export type RealtimeStatus = 'SUBSCRIBED' | 'CHANNEL_ERROR' | 'TIMED_OUT' | 'CLOSED' | string;

export function shouldCatchUp(status: RealtimeStatus): boolean {
  return status === 'SUBSCRIBED';
}
export function shouldRetry(status: RealtimeStatus): boolean {
  return status === 'CHANNEL_ERROR' || status === 'TIMED_OUT';
}
