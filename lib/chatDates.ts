// Chat date separators + honest presence label.
export type ChatListItem<T> =
  | { kind: 'separator'; id: string; label: string }
  | { kind: 'message'; id: string; message: T };

export function chatDateLabel(iso: string, today = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOf(today) - startOf(date)) / 86400000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function withDateSeparators<T extends { id: string; created_at: string }>(
  messages: readonly T[],
): ChatListItem<T>[] {
  const items: ChatListItem<T>[] = [];
  let lastLabel = '';
  for (const message of messages) {
    const label = chatDateLabel(message.created_at);
    if (label && label !== lastLabel) {
      items.push({ kind: 'separator', id: `sep-${label}-${message.id}`, label });
      lastLabel = label;
    }
    items.push({ kind: 'message', id: message.id, message });
  }
  return items;
}

/**
 * Header ka last seen aakhri aaye message ke time se banta hai.
 * Aaj/kal ke liye din ka naam, usse purana ho to poori date.
 */
export function lastSeenLabel(lastMessageAt: string | null, now = Date.now()): string {
  if (!lastMessageAt) return '';
  const ts = Date.parse(lastMessageAt);
  if (!Number.isFinite(ts)) return '';
  const date = new Date(ts);
  const day = chatDateLabel(lastMessageAt, new Date(now));
  const when = day === 'Today'
    ? 'today'
    : day === 'Yesterday'
      ? 'yesterday'
      : `on ${day}`;
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return `Last seen ${when} at ${time}`;
}

/**
 * Online/Last seen ka EK hi rule dono taraf (Student chat aur
 * Expert chat): aakhri aaya message pichhle 150 second ke andar
 * ho to "Online", warna "Last seen …". Pehle Student taraf
 * ~150s (60s + 90s timer) aur Expert taraf 5 minute tha, isliye
 * ek hi bande ko ek taraf Online aur dusri taraf Last seen
 * dikhta tha. Window yahin ek jagah hai; dono screen
 * usePresenceLabel se yahi label leti hain.
 */
export const PRESENCE_ONLINE_WINDOW_MS = 150_000;

function presenceAgeMs(lastMessageAt: string | null, now: number): number | null {
  if (!lastMessageAt) return null;
  const ts = Date.parse(lastMessageAt);
  if (!Number.isFinite(ts)) return null;
  // Server clock device se thoda aage ho to message "future" ka
  // lagta hai; use abhi aaya hua hi maano, Online gayab na ho.
  return Math.max(0, now - ts);
}

export function isPresenceOnline(lastMessageAt: string | null, now = Date.now()): boolean {
  const age = presenceAgeMs(lastMessageAt, now);
  return age !== null && age <= PRESENCE_ONLINE_WINDOW_MS;
}

/**
 * Online khatm hone mein kitna time bacha hai, taaki screen exact
 * usi pal timer se label Last seen par badal de (stale Online na
 * rahe). Online na ho to null.
 */
export function msUntilPresenceOffline(
  lastMessageAt: string | null,
  now = Date.now(),
): number | null {
  const age = presenceAgeMs(lastMessageAt, now);
  if (age === null || age > PRESENCE_ONLINE_WINDOW_MS) return null;
  return PRESENCE_ONLINE_WINDOW_MS - age;
}

export function presenceLabel(lastMessageAt: string | null, now = Date.now()): string {
  if (!lastMessageAt || !Number.isFinite(Date.parse(lastMessageAt))) return '';
  if (isPresenceOnline(lastMessageAt, now)) return 'Online';
  return lastSeenLabel(lastMessageAt, now);
}
