import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
import { useSyncExternalStore } from 'react';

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

// Connection ki haalat: offline, slow (2G/3G) ya online. Upar
// wali chhoti bar isi se banti hai, full-screen error kabhi nahi
// (Varun, 22 Dec 2026).
export type ConnectionQuality = 'online' | 'slow' | 'offline';

export function connectionQuality(
  state: {
    isConnected: boolean | null;
    isInternetReachable: boolean | null;
    type?: string;
    details?: unknown;
  } | null,
): ConnectionQuality {
  if (!isOnlineState(state)) return 'offline';
  const generation = (state?.details as { cellularGeneration?: unknown } | null)
    ?.cellularGeneration;
  if (generation === '2g' || generation === '3g') return 'slow';
  return 'online';
}

let currentOnline = true;
let currentQuality: ConnectionQuality = 'online';
const listeners = new Set<(online: boolean) => void>();
const qualityListeners = new Set<(quality: ConnectionQuality) => void>();
let subscribed = false;

function ensureSubscription() {
  if (subscribed) return;
  subscribed = true;
  // NetInfo ka native hissa kisi build mein na mile to ye call
  // effect ke andar throw karke app gira deti thi. Offline banner
  // na chale to chalega, app crash nahi hona chahiye.
  try {
  const apply = (state: NetInfoState) => {
    const online = isOnlineState(state);
    if (online !== currentOnline) {
      currentOnline = online;
      listeners.forEach((listener) => listener(online));
    }
    const quality = connectionQuality(state);
    if (quality !== currentQuality) {
      currentQuality = quality;
      qualityListeners.forEach((listener) => listener(quality));
    }
  };
  NetInfo.addEventListener(apply);
  void NetInfo.fetch().then(apply).catch(() => undefined);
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

function subscribeOnlineStore(onStoreChange: () => void): () => void {
  return subscribeOnline(() => onStoreChange());
}

function getOnlineSnapshot(): boolean {
  return currentOnline;
}

export function useOnline(): boolean {
  return useSyncExternalStore(
    subscribeOnlineStore,
    getOnlineSnapshot,
    getOnlineSnapshot,
  );
}

export function subscribeConnectionQuality(
  listener: (quality: ConnectionQuality) => void,
): () => void {
  ensureSubscription();
  qualityListeners.add(listener);
  return () => { qualityListeners.delete(listener); };
}

function subscribeQualityStore(onStoreChange: () => void): () => void {
  return subscribeConnectionQuality(() => onStoreChange());
}

function getQualitySnapshot(): ConnectionQuality {
  return currentQuality;
}

export function useConnectionQuality(): ConnectionQuality {
  return useSyncExternalStore(
    subscribeQualityStore,
    getQualitySnapshot,
    getQualitySnapshot,
  );
}
