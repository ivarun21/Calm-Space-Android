import { useSyncExternalStore } from 'react';
import { areEntryGatesClear, subscribeEntryGates } from '@/lib/entryGates';

export function useEntryGatesClear(userId?: string | null) {
  return useSyncExternalStore(
    subscribeEntryGates,
    () => areEntryGatesClear(userId),
    () => false,
  );
}
