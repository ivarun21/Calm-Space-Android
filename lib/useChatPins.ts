import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from '@/lib/appAlert';
import {
  chatPinStorageKey,
  sanitizeChatPins,
  toggleChatPin,
} from '@/lib/chatPins';

// Student/Peer/Admin inbox aur Expert consultations, dono ka
// pin ek hi tareeke se chalta hai: ek hi phone wali copy, ek
// hi limit, account badalte hi purane account ke pin naye par
// kabhi nahi aate. Server sync abhi nahi hai (database badlav
// Varun ki haan ke baad hi hoga), isliye dusre phone par pin
// abhi nahi dikhega — ye baat chhupayi nahi jaati.
export function useChatPins(ownerId: string | null | undefined) {
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);
  const ownerRef = useRef(ownerId ?? null);
  // Load pura hone se pehle pin dab jaye to load us naye pin ko
  // purani copy se overwrite na kar de.
  const touchedRef = useRef(false);

  const [prevOwnerId, setPrevOwnerId] = useState(ownerId ?? null);
  if (prevOwnerId !== (ownerId ?? null)) {
    setPrevOwnerId(ownerId ?? null);
    setPinnedIds([]);
  }
  useEffect(() => {
    ownerRef.current = ownerId ?? null;
    touchedRef.current = false;
  }, [ownerId]);

  useEffect(() => {
    const owner = ownerId;
    if (!owner) return;
    let live = true;
    void (async () => {
      try {
        const saved = await AsyncStorage.getItem(chatPinStorageKey(owner));
        if (!live || ownerRef.current !== owner || touchedRef.current) return;
        setPinnedIds(sanitizeChatPins(saved ? JSON.parse(saved) : []));
      } catch {
        // Pin na mile to koi chat pin nahi mani jayegi.
      }
    })();
    return () => { live = false; };
  }, [ownerId]);

  const togglePin = useCallback(async (partnerId: string) => {
    const owner = ownerId;
    if (!owner || !partnerId) return;
    const result = toggleChatPin(pinnedIds, partnerId);
    if (result.kind === 'limit') {
      Alert.alert('Cannot pin chat', 'Unpin one chat first to pin this chat.');
      return;
    }
    touchedRef.current = true;
    setPinnedIds(result.next);
    try {
      await AsyncStorage.setItem(
        chatPinStorageKey(owner), JSON.stringify(result.next));
    } catch {
      // Save na ho to pin is baar ke liye hi rahega.
    }
  }, [ownerId, pinnedIds]);

  return { pinnedIds, togglePin };
}
