import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
import { useEffect, useState } from 'react';

// Internet hai ya nahi: ek hi jagah se poora app jaanta hai.
// isInternetReachable null ho to connected ko hi sach maano,
// warna app bina wajah offline dikhayega.
export function isOnlineState(
  state: Pick<NetInfoState, 'isConnected' | 'isInternetReachable'> | null,
): boolean {
  if (!state) return true;
  if (state.isConnected === false) return false;
  if (state.isInternetReachable === false) return false;
  return true;
}

let currentOnline = true;
const listeners = new Set<(online: boolean) => void>();
let subscribed = false;

function ensureSubscription() {
  if (subscribed) return;
  subscribed = true;
  // NetInfo ka native hissa kisi build mein na mile to ye call
  // effect ke andar throw karke app gira deti thi. Offline banner
  // na chale to chalega, app crash nahi hona chahiye.
  try {
  NetInfo.addEventListener((state) => {
    const online = isOnlineState(state);
    if (online === currentOnline) return;
    currentOnline = online;
    listeners.forEach((listener) => listener(online));
  });
  void NetInfo.fetch().then((state) => {
    const online = isOnlineState(state);
    if (online !== currentOnline) {
      currentOnline = online;
      listeners.forEach((listener) => listener(online));
    }
  }).catch(() => undefined);
  } catch {
    // Connectivity jaankari nahi mili: online hi maano.
  }
}

/** Last known connectivity, for submit-time guards that must
 * answer immediately instead of awaiting a network round-trip. */
export function isOnlineNow(): boolean {
  ensureSubscription();
  return currentOnline;
}

export function subscribeOnline(listener: (online: boolean) => void): () => void {
  ensureSubscription();
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(currentOnline);
  useEffect(() => {
    ensureSubscription();
    setOnline(currentOnline);
    return subscribeOnline(setOnline);
  }, []);
  return online;
}
