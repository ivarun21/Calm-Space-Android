// Register/login ke baad ka order pakka rakhne wala signal:
// pehle MFA, phir Security PIN, phir details confirm, phir Home.
// Mood jaisi auto cheez tabhi khulegi jab ye signal clear ho,
// warna Home peeche load hokar PIN/details ke upar aa jati thi.
let clearUserId: string | null = null;
const listeners = new Set<() => void>();

export function setEntryGatesClear(userId: string | null, clear: boolean) {
  const next = clear ? userId : null;
  if (clearUserId === next) return;
  clearUserId = next;
  listeners.forEach((listener) => listener());
}

export function areEntryGatesClear(userId?: string | null) {
  return !!userId && clearUserId === userId;
}

export function subscribeEntryGates(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
