import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from '@/lib/appAlert';
import { supabase } from '@/lib/supabase';
import {
  subscribeWithResubscribe,
  uniqueChannelName,
} from '@/lib/realtimeChannel';
import {
  chatPinPendingStorageKey,
  chatPinStorageKey,
  mergeChatPins,
  sanitizeChatPinPending,
  sanitizeChatPins,
  toggleChatPin,
  type ChatPinPendingOp,
} from '@/lib/chatPins';

// Student/Peer/Admin inbox aur Expert consultations, dono ka
// pin ek hi tareeke se chalta hai: phone wali copy turant,
// server wali copy (chat_pins) peeche se sync, dusre phone ka
// badlav realtime se. Net na ho to badlav pending bankar
// phone par rukta hai aur agli sync par server chala jata
// hai. Account badalte hi purane account ke pin naye par
// kabhi nahi aate. Server table live na ho tab bhi pin phone
// par pehle jaisa chalta hai, tootta nahi.

async function readLocal(owner: string): Promise<{
  pins: string[];
  pending: ChatPinPendingOp[];
}> {
  try {
    const [savedPins, savedPending] = await Promise.all([
      AsyncStorage.getItem(chatPinStorageKey(owner)),
      AsyncStorage.getItem(chatPinPendingStorageKey(owner)),
    ]);
    return {
      pins: sanitizeChatPins(savedPins ? JSON.parse(savedPins) : []),
      pending: sanitizeChatPinPending(
        savedPending ? JSON.parse(savedPending) : []),
    };
  } catch {
    return { pins: [], pending: [] };
  }
}

async function saveLocal(
  owner: string,
  pins: string[],
  pending: ChatPinPendingOp[],
): Promise<void> {
  try {
    await Promise.all([
      AsyncStorage.setItem(chatPinStorageKey(owner), JSON.stringify(pins)),
      AsyncStorage.setItem(
        chatPinPendingStorageKey(owner), JSON.stringify(pending)),
    ]);
  } catch {
    // Save na ho to pin is baar ke liye hi rahega.
  }
}

/** Server wali pin copy; table live na ho ya net na ho to null. */
async function fetchServerPins(owner: string): Promise<string[] | null> {
  try {
    const { data, error } = await supabase
      .from('chat_pins')
      .select('partner_id')
      .eq('owner_id', owner)
      .order('created_at', { ascending: true });
    if (error || !data) return null;
    return sanitizeChatPins(
      data.map((row: { partner_id: string }) => row.partner_id));
  } catch {
    return null;
  }
}

const isPinLimitError = (error: unknown): boolean => {
  const e = error as { code?: string; message?: string } | null;
  return e?.code === 'P0001'
    || String(e?.message ?? '').includes('chat pin limit');
};

export function useChatPins(ownerId: string | null | undefined) {
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);
  const ownerRef = useRef(ownerId ?? null);
  const pinsRef = useRef<string[]>([]);
  const pendingRef = useRef<ChatPinPendingOp[]>([]);
  // Load pura hone se pehle pin dab jaye to load us naye pin ko
  // purani copy se overwrite na kar de.
  const touchedRef = useRef(false);
  const syncingRef = useRef(false);

  const [prevOwnerId, setPrevOwnerId] = useState(ownerId ?? null);
  if (prevOwnerId !== (ownerId ?? null)) {
    setPrevOwnerId(ownerId ?? null);
    setPinnedIds([]);
  }
  useEffect(() => {
    ownerRef.current = ownerId ?? null;
    pinsRef.current = [];
    pendingRef.current = [];
    touchedRef.current = false;
  }, [ownerId]);

  const applyPins = useCallback((owner: string, next: string[]) => {
    if (ownerRef.current !== owner) return;
    pinsRef.current = next;
    setPinnedIds(next);
  }, []);

  /**
   * Server se merge karke farq server par bhej do. Jo badlav
   * server na le, woh pending bankar phone par rukta hai.
   */
  const syncWithServer = useCallback(async (owner: string) => {
    if (syncingRef.current) return;
    syncingRef.current = true;
    try {
      const server = await fetchServerPins(owner);
      if (server === null || ownerRef.current !== owner) return;
      const merged = mergeChatPins(server, pinsRef.current, pendingRef.current);
      applyPins(owner, merged);
      const toInsert = merged.filter((id) => !server.includes(id));
      const toDelete = server.filter((id) => !merged.includes(id));
      const stillPending: ChatPinPendingOp[] = [];
      for (const partnerId of toInsert) {
        const { error } = await supabase.from('chat_pins')
          .insert({ owner_id: owner, partner_id: partnerId });
        // 23505: dusre phone ne wahi pin pehle laga diya, ho gaya.
        if (error && error.code !== '23505') {
          stillPending.push({ partnerId, action: 'pin' });
        }
      }
      for (const partnerId of toDelete) {
        const { error } = await supabase.from('chat_pins')
          .delete()
          .eq('owner_id', owner)
          .eq('partner_id', partnerId);
        if (error) stillPending.push({ partnerId, action: 'unpin' });
      }
      if (ownerRef.current !== owner) return;
      pendingRef.current = stillPending;
      await saveLocal(owner, pinsRef.current, stillPending);
    } catch {
      // Sync fail ho to phone wali copy chalti rehti hai.
    } finally {
      syncingRef.current = false;
    }
  }, [applyPins]);

  useEffect(() => {
    const owner = ownerId;
    if (!owner) return;
    let live = true;
    void (async () => {
      const local = await readLocal(owner);
      if (!live || ownerRef.current !== owner) return;
      pendingRef.current = local.pending;
      if (!touchedRef.current) applyPins(owner, local.pins);
      await syncWithServer(owner);
    })();
    // Dusre phone ka pin/unpin yahan turant dikhe.
    const stopRealtime = subscribeWithResubscribe(
      () => supabase
        .channel(uniqueChannelName(`chat_pins_${owner}`))
        .on('postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'chat_pins',
            filter: `owner_id=eq.${owner}`,
          },
          () => { void syncWithServer(owner); }),
      (channel) => supabase.removeChannel(channel),
      (status) => {
        if (status === 'SUBSCRIBED') void syncWithServer(owner);
      },
    );
    return () => {
      live = false;
      stopRealtime();
    };
  }, [ownerId, applyPins, syncWithServer]);

  const togglePin = useCallback(async (partnerId: string) => {
    const owner = ownerId;
    if (!owner || !partnerId) return;
    const result = toggleChatPin(pinsRef.current, partnerId);
    if (result.kind === 'limit') {
      Alert.alert('Cannot pin chat', 'Unpin one chat first to pin this chat.');
      return;
    }
    touchedRef.current = true;
    const pinning = result.next.includes(partnerId);
    applyPins(owner, result.next);
    // Server par bhejo; na jaye to pending bankar ruk jayega.
    let serverOk = false;
    let limitHit = false;
    try {
      const { error } = pinning
        ? await supabase.from('chat_pins')
          .insert({ owner_id: owner, partner_id: partnerId })
        : await supabase.from('chat_pins')
          .delete()
          .eq('owner_id', owner)
          .eq('partner_id', partnerId);
      serverOk = !error || error.code === '23505';
      limitHit = Boolean(error) && isPinLimitError(error);
    } catch {
      serverOk = false;
    }
    if (ownerRef.current !== owner) return;
    if (limitHit) {
      // Dusre phone par jagah bhar gayi: jhootha pin mat dikhao,
      // server wali asal copy le aao aur saaf batao.
      pendingRef.current = pendingRef.current
        .filter((op) => op.partnerId !== partnerId);
      Alert.alert('Cannot pin chat', 'Unpin one chat first to pin this chat.');
      await syncWithServer(owner);
      return;
    }
    pendingRef.current = [
      ...pendingRef.current.filter((op) => op.partnerId !== partnerId),
      ...(serverOk
        ? []
        : [{ partnerId, action: pinning ? 'pin' as const : 'unpin' as const }]),
    ];
    await saveLocal(owner, pinsRef.current, pendingRef.current);
  }, [ownerId, applyPins, syncWithServer]);

  return { pinnedIds, togglePin };
}
