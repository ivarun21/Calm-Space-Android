// Pin ki hui chat sabse upar rehti hai. Abhi pin sirf isi
// phone par yaad rehta hai (server sync ke liye database
// badlav chahiye, woh Varun ki haan ke bina nahi hoga).
// Limit andar hi rehti hai: screen par number kabhi nahi
// dikhta, sirf "Unpin one chat first" wala message aata hai.

/** Andar ki limit; UI mein ye number kabhi mat dikhao. */
export const MAX_CHAT_PINS = 3;

export const chatPinStorageKey = (ownerId: string): string =>
  `chatPins:${ownerId}`;

/**
 * Phone par rakhi purani/kharab copy saaf karke lao: sirf
 * asli id, duplicate nahi, limit se zyada nahi. Warna purani
 * copy mein zyada pin aa jayein to naya pin hamesha rukta
 * rehta aur wajah screen par dikhti hi nahi.
 */
export function sanitizeChatPins(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const pins: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || !item || seen.has(item)) continue;
    seen.add(item);
    pins.push(item);
    if (pins.length >= MAX_CHAT_PINS) break;
  }
  return pins;
}

export type ChatPinToggle =
  | { kind: 'ok'; next: string[] }
  | { kind: 'limit' };

/** Pin hai to hatao, nahi hai to lagao; limit par saaf mana. */
export function toggleChatPin(
  pinnedIds: readonly string[],
  partnerId: string,
): ChatPinToggle {
  const current = sanitizeChatPins([...pinnedIds]);
  if (current.includes(partnerId)) {
    return { kind: 'ok', next: current.filter((id) => id !== partnerId) };
  }
  if (current.length >= MAX_CHAT_PINS) return { kind: 'limit' };
  return { kind: 'ok', next: [...current, partnerId] };
}
