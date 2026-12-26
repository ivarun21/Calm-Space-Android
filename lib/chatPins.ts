// Pin ki hui chat sabse upar rehti hai. Pin server par bhi
// sync hota hai (chat_pins, Varun ki haan 26 Dec 2026), taaki
// dusre phone par bhi wahi pin dikhe. Net na ho to phone wali
// copy chalti hai aur badlav pending bankar baad mein server
// par chala jata hai. Limit andar hi rehti hai: screen par
// number kabhi nahi dikhta, sirf "Unpin one chat first" wala
// message aata hai.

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

export const chatPinPendingStorageKey = (ownerId: string): string =>
  `chatPinPending:${ownerId}`;

/** Net na hone par phone par ruka hua pin badlav. */
export interface ChatPinPendingOp {
  partnerId: string;
  action: 'pin' | 'unpin';
}

export function sanitizeChatPinPending(value: unknown): ChatPinPendingOp[] {
  if (!Array.isArray(value)) return [];
  const byPartner = new Map<string, ChatPinPendingOp>();
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const { partnerId, action } = item as Partial<ChatPinPendingOp>;
    if (typeof partnerId !== 'string' || !partnerId) continue;
    if (action !== 'pin' && action !== 'unpin') continue;
    // Ek partner ka aakhri badlav hi asal hai.
    byPartner.set(partnerId, { partnerId, action });
  }
  return [...byPartner.values()];
}

/** Pending badlav list par lagao; limit kabhi paar nahi hoti. */
export function applyChatPinPending(
  pinnedIds: readonly string[],
  pending: readonly ChatPinPendingOp[],
): string[] {
  let next = sanitizeChatPins([...pinnedIds]);
  for (const op of pending) {
    if (op.action === 'unpin') {
      next = next.filter((id) => id !== op.partnerId);
    } else if (!next.includes(op.partnerId) && next.length < MAX_CHAT_PINS) {
      next = [...next, op.partnerId];
    }
  }
  return next;
}

/**
 * Server wali copy aur phone wali copy merge karo.
 * Server pehle (dusre phone ka badlav asal hai), phir phone
 * ke woh pin jo server par abhi nahi gaye (pehla sync ya
 * offline pin), aakhir mein pending unpin — warna offline
 * unpin ki hui chat merge mein wapas pin ho jati.
 */
export function mergeChatPins(
  serverIds: readonly string[],
  localIds: readonly string[],
  pending: readonly ChatPinPendingOp[],
): string[] {
  const pendingUnpin = new Set(
    pending.filter((op) => op.action === 'unpin').map((op) => op.partnerId));
  const merged = sanitizeChatPins([
    ...serverIds.filter((id) => !pendingUnpin.has(id)),
    ...localIds.filter((id) => !pendingUnpin.has(id)),
  ]);
  return applyChatPinPending(merged, pending);
}
