import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

// Pull-to-refresh: sirf ye page nahi, poori app ka data sync hota hai.
// Circle tab tak ghoomta rehta hai jab tak sync poora na ho jaye,
// slow internet par bhi beech me nahi rukta.
//
// Ye state screen ke bahar rakhi hai, isliye user doosri jagah jaakar
// Settings par wapas aaye to bhi circle ghoomta hua hi milega.
// Spinner kuch rokta nahi: user kahin bhi koi bhi action kar sakta hai.
let syncing = false;
let sharedQueryClient: QueryClient | null = null;
const listeners = new Set<(value: boolean) => void>();

function setSyncing(value: boolean) {
  syncing = value;
  listeners.forEach((listener) => listener(value));
}

async function runAppSync() {
  if (syncing || !sharedQueryClient) return;
  setSyncing(true);
  try {
    // Saari queries purani mark karke jo screen par hain unhe
    // dobara lao; promise tabhi poora hoga jab data aa jayega.
    await sharedQueryClient.invalidateQueries();
    await sharedQueryClient.refetchQueries({ type: 'active' });
  } catch {
    // Sync fail ho to bhi circle ruk jaye, app chalti rahe.
  } finally {
    setSyncing(false);
  }
}

function subscribeSyncing(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  return () => {
    listeners.delete(onStoreChange);
  };
}

function getSyncingSnapshot(): boolean {
  return syncing;
}

export function useAppRefresh() {
  const queryClient = useQueryClient();
  // Render ke beech bahar ki value badalna side effect hai; client
  // effect mein rakho. onRefresh hamesha mount ke baad hi chalta hai,
  // isliye sync ko client tab tak mil chuka hota hai.
  useEffect(() => {
    sharedQueryClient = queryClient;
  }, [queryClient]);
  const refreshing = useSyncExternalStore(
    subscribeSyncing,
    getSyncingSnapshot,
    getSyncingSnapshot,
  );

  const onRefresh = useCallback(() => {
    void runAppSync();
  }, []);

  return { refreshing, onRefresh };
}
