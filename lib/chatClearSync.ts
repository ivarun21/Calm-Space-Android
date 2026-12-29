// Chat delete/clear account-level hai: ek phone par delete karo to
// usi account ke sab phone par purane message chhup jayein. Dusre
// bande ki copy nahi mit-ti (messages table shared hai), isliye
// server par sirf cutoff (tombstone) rakha hai: chat_clears.
// Table live na ho to phone wali copy chalti hai, error nahi.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import {
  chatClearPrefix, chatClearStorageKey, parseChatClearCutoff, parseChatClearCutoffs,
} from '@/lib/chatClearStorage';

export function mergeChatClearCutoffs(
  local: ReadonlyMap<string, number>,
  remote: ReadonlyMap<string, number>,
): Map<string, number> {
  const merged = new Map(local);
  for (const [partnerId, cutoff] of remote) {
    merged.set(partnerId, Math.max(merged.get(partnerId) ?? 0, cutoff));
  }
  return merged;
}

async function loadLocal(ownerId: string): Promise<Map<string, number>> {
  try {
    const keys = (await AsyncStorage.getAllKeys())
      .filter((key) => key.startsWith(chatClearPrefix(ownerId)));
    if (!keys.length) return new Map();
    return parseChatClearCutoffs(ownerId, await AsyncStorage.multiGet(keys));
  } catch { return new Map(); }
}

async function pushCutoffs(ownerId: string, cutoffs: ReadonlyMap<string, number>) {
  if (!cutoffs.size) return;
  try {
    await supabase.from('chat_clears').upsert(
      [...cutoffs].map(([partnerId, cutoff]) => ({
        owner_id: ownerId, partner_id: partnerId,
        cutoff_at: new Date(cutoff).toISOString(),
        updated_at: new Date().toISOString(),
      })), { onConflict: 'owner_id,partner_id' });
  } catch { /* table live nahi / offline: local copy asal hai */ }
}

/** Local + server cutoff merge; jo phone par naya hai server bhej do. */
export async function fetchChatClearCutoffs(ownerId: string): Promise<Map<string, number>> {
  const local = await loadLocal(ownerId);
  try {
    const { data, error } = await supabase.from('chat_clears')
      .select('partner_id, cutoff_at').eq('owner_id', ownerId).limit(1000);
    if (error || !data) return local;
    const remote = new Map<string, number>();
    for (const row of data as { partner_id: string; cutoff_at: string }[]) {
      const cutoff = Date.parse(row.cutoff_at);
      if (row.partner_id && Number.isFinite(cutoff)) remote.set(row.partner_id, cutoff);
    }
    const merged = mergeChatClearCutoffs(local, remote);
    await AsyncStorage.multiSet([...merged].map(([partnerId, cutoff]) =>
      [chatClearStorageKey(ownerId, partnerId), String(cutoff)] as [string, string]));
    const localNewer = new Map([...local].filter(
      ([partnerId, cutoff]) => cutoff > (remote.get(partnerId) ?? 0)));
    void pushCutoffs(ownerId, localNewer);
    return merged;
  } catch { return local; }
}

export async function fetchChatClearCutoff(ownerId: string, partnerId: string): Promise<number | null> {
  const local = parseChatClearCutoff(
    await AsyncStorage.getItem(chatClearStorageKey(ownerId, partnerId)).catch(() => null));
  const all = await fetchChatClearCutoffs(ownerId);
  return all.get(partnerId) ?? local;
}

/** Delete/clear: pehle phone, phir account (sab device). */
export async function saveChatClear(ownerId: string, partnerId: string, cutoff: number): Promise<void> {
  const previous = parseChatClearCutoff(
    await AsyncStorage.getItem(chatClearStorageKey(ownerId, partnerId)).catch(() => null)) ?? 0;
  const next = Math.max(previous, cutoff);
  await AsyncStorage.setItem(chatClearStorageKey(ownerId, partnerId), String(next));
  await pushCutoffs(ownerId, new Map([[partnerId, next]]));
}
